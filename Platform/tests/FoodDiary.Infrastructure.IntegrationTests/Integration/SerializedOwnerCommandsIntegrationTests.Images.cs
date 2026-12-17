using System.Data;
using System.Data.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Application.Commands.ConfirmUpload;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Images.Domain.ValueObjects;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SerializedOwnerCommandsIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(false, false)]
    [InlineData(false, true)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task ImageStorageRunsOnceOutsideTransactionWhenFinalizationFailsAsync(bool promote, bool loseAcknowledgement) {
        await using FoodDiaryDbContext read = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("image-commit@example.com", "hash");
        var asset = ImageAsset.Create(owner.Id, "images/commit.jpg", "https://cdn.example.com/commit.jpg", keepPrivate: true);
        if (promote) {
            asset.Confirm();
        }
        read.AddRange(owner, asset);
        await read.SaveChangesAsync();
        var fault = new ImageCommitFault(loseAcknowledgement);
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(read.Database.GetConnectionString(), provider => provider.EnableRetryOnFailure(2, TimeSpan.Zero, errorCodesToAdd: null))
            .AddInterceptors(fault).Options;
        await using var root = new FoodDiaryDbContext(options);
        IImageStorageService storage = Substitute.For<IImageStorageService>();
        var key = ObjectStorageKey.FromStoredValue(asset.ObjectKey);
        int writes = 0;
        bool transactionOpen = true;
        async Task<ImageObjectValidationResult> WriteAsync(CancellationToken token) {
            writes++;
            int pid = ((NpgsqlConnection)root.Database.GetDbConnection()).ProcessID;
            transactionOpen = await read.Database.SqlQuery<bool>(
                $"""SELECT xact_start IS NOT NULL AS "Value" FROM pg_stat_activity WHERE pid = {pid}""").SingleAsync(token);
            return ImageObjectValidationResult.Accepted;
        }
        storage.ConfirmPrivateUploadedObjectAsync(key, Arg.Any<CancellationToken>()).Returns(call => WriteAsync(call.Arg<CancellationToken>()));
        storage.PromotePrivateImageAsync(key, Arg.Any<CancellationToken>()).Returns(call => WriteAsync(call.Arg<CancellationToken>()));
        await using ServiceProvider provider = CreateProvider(root, storage);

        Result result = promote
            ? await provider.GetRequiredService<IRecipeImagePromotionService>().PromoteAsync(asset.Id, owner.Id, CancellationToken.None)
            : await ImageHandler(provider, storage).Handle(new ConfirmImageUploadCommand(owner.Id.Value, asset.Id.Value), CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.False(transactionOpen);
        Assert.Equal(ConnectionState.Closed, root.Database.GetDbConnection().State);
        Assert.Equal(1, writes);
        Assert.Equal(loseAcknowledgement ? 1 : 2, fault.Commits);
        ImageAsset persisted = await read.ImageAssets.AsNoTracking().SingleAsync();
        Assert.True(persisted.IsConfirmed);
        Assert.Equal(!promote, persisted.IsPrivate);
        Assert.Equal(promote ? key.ForPrivateConfirmedImage().Value : key.Value,
            await read.ImageObjectDeletionOutbox.Select(item => item.ObjectKey).SingleAsync());
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task DeleteAndAccountPurgeWaitForStorageAndProceedAfterCancellationAsync(bool purge) {
        await using FoodDiaryDbContext root = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("leased-upload@example.com", "hash");
        var asset = ImageAsset.Create(owner.Id, "images/leased.jpg", "https://cdn.example.com/leased.jpg");
        root.AddRange(owner, asset);
        await root.SaveChangesAsync();
        root.ChangeTracker.Clear();
        await using FoodDiaryDbContext deleting = databaseFixture.CreateDbContext(root.Database.GetConnectionString()!);
        await using ServiceProvider deletion = CreateProvider(deleting);
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        using var cancellation = CancellationTokenSource.CreateLinkedTokenSource(deadline.Token);
        var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        IImageStorageService storage = Substitute.For<IImageStorageService>();
        storage.ConfirmUploadedObjectAsync(ObjectStorageKey.FromStoredValue(asset.ObjectKey), Arg.Any<CancellationToken>()).Returns(async call => {
            entered.TrySetResult();
            await Task.Delay(Timeout.InfiniteTimeSpan, call.Arg<CancellationToken>());
            return ImageObjectValidationResult.Accepted;
        });
        await using ServiceProvider provider = CreateProvider(root, storage);
        Task<Result<ConfirmImageUploadResult>> writing = ImageHandler(provider, storage).Handle(
            new ConfirmImageUploadCommand(owner.Id.Value, asset.Id.Value), cancellation.Token);
        await entered.Task.WaitAsync(deadline.Token);

        Task<bool> DeleteAsync() => deletion.GetRequiredService<IModuleTransactionCoordinator>().ExecuteAsync(async (_, token) => {
            await deleting.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout = '300ms'", token);
            if (purge) {
                IUserDataPurgeParticipant participant = deletion.GetServices<IUserDataPurgeParticipant>().Single(item => item.Order == 135);
                await participant.PurgeAsync(owner.Id, reassignTarget: null, token);
                return true;
            }
            return (await deletion.GetRequiredService<IOwnedImageAssetCleanupService>()
                .DeleteOwnedIfUnusedAsync(asset.Id, owner.Id, token)).Deleted;
        }, deadline.Token);

        try {
            PostgresException conflict = await Assert.ThrowsAsync<PostgresException>(DeleteAsync);
            Assert.Equal(PostgresErrorCodes.LockNotAvailable, conflict.SqlState);
            Assert.Empty(await deleting.ImageObjectDeletionOutbox.AsNoTracking().ToListAsync(deadline.Token));
        } finally {
            await cancellation.CancelAsync();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => writing);
        }

        Assert.True(await DeleteAsync());
        Assert.Empty(await deleting.ImageAssets.AsNoTracking().ToListAsync(deadline.Token));
        Assert.Equal(2, await deleting.ImageObjectDeletionOutbox.CountAsync(deadline.Token));
    }

    [ExcludeFromCodeCoverage]
    private sealed class ImageCommitFault(bool loseAcknowledgement) : DbTransactionInterceptor {
        public int Commits { get; private set; }

        public override ValueTask<InterceptionResult> TransactionCommittingAsync(DbTransaction transaction,
            TransactionEventData eventData, InterceptionResult result, CancellationToken cancellationToken = default) {
            Commits++;
            if (Commits == 1 && !loseAcknowledgement) {
                throw new TimeoutException("Transient failure before COMMIT.");
            }
            return ValueTask.FromResult(result);
        }

        public override Task TransactionCommittedAsync(DbTransaction transaction, TransactionEndEventData eventData,
            CancellationToken cancellationToken = default) {
            if (loseAcknowledgement && Commits == 1) {
                throw new TimeoutException("COMMIT succeeded but the acknowledgement was lost.");
            }
            return Task.CompletedTask;
        }
    }
}
