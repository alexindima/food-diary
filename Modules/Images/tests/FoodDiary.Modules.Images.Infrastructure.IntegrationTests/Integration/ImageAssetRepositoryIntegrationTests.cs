using System.Data.Common;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Infrastructure.Persistence;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using NSubstitute;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Images.Application.Abstractions.Models;
using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.ReadModel.Composition.Images;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Infrastructure.Persistence.Images;

namespace FoodDiary.Modules.Images.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class ImageAssetRepositoryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task CleanupCursor_PreservesEqualTimestampRowsAfterPreviousPageDeletion() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("image-cursor@example.com", "hash");
        ImageAsset[] assets = [.. Enumerable.Range(0, 3).Select(i => ImageAsset.Create(user.Id, FormattableString.Invariant($"cursor/{i}"), FormattableString.Invariant($"https://cdn.example.com/{i}")))];
        DateTime created = new(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        context.Users.Add(user);
        context.ImageAssets.AddRange(assets);
        foreach (ImageAsset asset in assets) {
            context.Entry(asset).Property(item => item.CreatedOnUtc).CurrentValue = created;
        }
        await context.SaveChangesAsync();
        var query = new ImageAssetUsageQuery(context);
        IReadOnlyList<ImageCleanupCandidate> first = await query.GetUnusedCandidatesOlderThanAsync(created.AddDays(1), 2);
        Assert.Equal(2, first.Count);
        context.ImageAssets.Remove(assets.Single(asset => asset.Id == first[0].Id));
        await context.SaveChangesAsync();

        IReadOnlyList<ImageCleanupCandidate> next = await query.GetUnusedCandidatesOlderThanAsync(created.AddDays(1), 2, first[^1]);

        ImageCleanupCandidate last = Assert.Single(next);
        Assert.DoesNotContain(first, candidate => candidate.Id == last.Id);
        Assert.Equal(assets.OrderBy(asset => asset.Id.Value).Last().Id, last.Id);
        Assert.Empty(await query.GetUnusedCandidatesOlderThanAsync(created.AddDays(1), 2, last));
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task OwnedLookup_HidesForeignAsset_AndPersistsConfirmation(bool keepPrivate) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("image-owner@example.com", "hash");
        var otherUser = User.Create("image-other@example.com", "hash");
        var asset = ImageAsset.Create(owner.Id, "images/pending.webp", "https://cdn.example.com/pending.webp", keepPrivate);
        context.Users.AddRange(owner, otherUser);
        context.ImageAssets.Add(asset);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var repository = new ImageAssetRepository(context.ImageAssets, new ImageAssetUsageQuery(context));

        ImageAsset? foreign = await repository.GetOwnedByIdAsync(asset.Id, otherUser.Id, CancellationToken.None);
        ImageAsset? owned = await repository.GetOwnedForUpdateAsync(asset.Id, owner.Id, CancellationToken.None);
        Assert.Null(foreign);
        Assert.NotNull(owned);
        Assert.Multiple(
            () => Assert.NotSame(asset, owned),
            () => Assert.Equal(owner.Id, owned.UserId),
            () => Assert.Equal("images/pending.webp", owned.ObjectKey),
            () => Assert.Equal("https://cdn.example.com/pending.webp", owned.Url),
            () => Assert.Equal(keepPrivate, owned.IsPrivate),
            () => Assert.False(owned.IsConfirmed));

        owned.Confirm();
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        ImageAsset? confirmed = await repository.GetOwnedByIdAsync(asset.Id, owner.Id, CancellationToken.None);
        Assert.NotNull(confirmed);
        Assert.Multiple(
            () => Assert.True(confirmed.IsConfirmed),
            () => Assert.Equal(keepPrivate, confirmed.IsPrivate));
    }

    [RequiresDockerFact]
    public async Task ImageStorageTransitionLocksAssetAgainstConcurrentDeletionAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("image-lock-owner@example.com", "hash");
        var asset = ImageAsset.Create(owner.Id, "images/private.webp", "https://cdn.example.com/private.webp", keepPrivate: true);
        asset.Confirm();
        context.Users.Add(owner);
        context.ImageAssets.Add(asset);
        await context.SaveChangesAsync();
        await using FoodDiaryDbContext deleting = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);

        await using IDbContextTransaction transaction = await context.Database.BeginTransactionAsync();
        IModuleTransactionCoordinator coordinator = Substitute.For<IModuleTransactionCoordinator>();
        coordinator.ExecuteAsync(Arg.Any<Func<DbTransaction, CancellationToken, Task<bool>>>(), Arg.Any<CancellationToken>())
            .Returns(call => call.Arg<Func<DbTransaction, CancellationToken, Task<bool>>>()(
                transaction.GetDbTransaction(), call.Arg<CancellationToken>()));
        await using ImagesDbContext images = context.CreateModuleContext<ImagesDbContext>(options => new ImagesDbContext(options));
        var runner = new EfImageConfirmationTransactionRunner(coordinator, images, context);

        Assert.True(await runner.ExecuteSerializedAsync(asset.Id, async token => {
            await using IDbContextTransaction deleteTransaction = await deleting.Database.BeginTransactionAsync(token);
            await deleting.Database.ExecuteSqlRawAsync("SET LOCAL lock_timeout = '200ms'", token);
            PostgresException lockFailure = await Assert.ThrowsAsync<PostgresException>(() =>
                deleting.ImageAssets.Where(item => item.Id == asset.Id).ExecuteDeleteAsync(token));
            Assert.Equal(PostgresErrorCodes.LockNotAvailable, lockFailure.SqlState);
            return true;
        }));

        await transaction.CommitAsync();
        Assert.Equal(1, await deleting.ImageAssets.Where(item => item.Id == asset.Id).ExecuteDeleteAsync());
    }

    [ExcludeFromCodeCoverage]
    private sealed class AssetReadCounter : DbCommandInterceptor {
        public List<int> FieldCounts { get; } = [];

        public override ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result,
            CancellationToken cancellationToken = default) {
            FieldCounts.Add(result.FieldCount);
            return ValueTask.FromResult(result);
        }
    }

    [RequiresDockerFact]
    public async Task Gallery_OneReadForValidationAndTwoForCleanupRegardlessOfImageCountAsync() {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("gallery-owner@example.test", "hash");
        var other = User.Create("gallery-other@example.test", "hash");
        ImageAsset[] assets = [.. Enumerable.Range(0, 10).Select(index => ImageAsset.Create(
            index == 0 ? other.Id : owner.Id, FormattableString.Invariant($"images/{index}.webp"),
            FormattableString.Invariant($"https://cdn.example.com/{index}.webp")))];
        var meal = Meal.Create(owner.Id, new DateTime(2026, 3, 29, 0, 0, 0, DateTimeKind.Utc));
        meal.AddAiSession(assets[1].Id, AiRecognitionSource.Photo,
            new DateTime(2026, 3, 29, 10, 0, 0, DateTimeKind.Utc), "analysis", []);
        writer.AddRange(owner, other, meal);
        writer.ImageAssets.AddRange(assets);
        await writer.SaveChangesAsync();

        var counter = new AssetReadCounter();
        await using var reader = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(writer.Database.GetConnectionString()).AddInterceptors(counter).Options);
        var repository = new ImageAssetRepository(reader.ImageAssets, new ImageAssetUsageQuery(reader));
        ImageAssetId[] ids = [.. assets.Select(asset => asset.Id)];

        IReadOnlyList<ImageAssetAccessRow> owned = await repository.GetOwnedAccessRowsAsync(ids, owner.Id, CancellationToken.None);
        Assert.Equal(4, Assert.Single(counter.FieldCounts));
        Assert.Equal(9, owned.Count);
        Assert.DoesNotContain(owned, row => row.Id == assets[0].Id);

        counter.FieldCounts.Clear();
        IReadOnlyList<ImageAsset> detached = await repository.GetByIdsAsync(ids, CancellationToken.None);
        IReadOnlySet<ImageAssetId> inUse = await repository.GetInUseIdsAsync(ids, CancellationToken.None);
        Assert.Equal(10, detached.Count);
        Assert.Equal(assets[1].Id, Assert.Single(inUse));
        Assert.Equal(2, counter.FieldCounts.Count);
        Assert.Empty(reader.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task MealAiSessionAsset_IsReportedInUse_AndExcludedFromUnusedCandidates() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("image-ai@example.com", "hash");
        var referencedAsset = ImageAsset.Create(user.Id, "images/ai-referenced.webp", "https://cdn.example.com/ai-referenced.webp");
        var unusedAsset = ImageAsset.Create(user.Id, "images/unused.webp", "https://cdn.example.com/unused.webp");

        var meal = Meal.Create(user.Id, new DateTime(2026, 3, 29, 0, 0, 0, DateTimeKind.Utc));
        meal.AddAiSession(
            referencedAsset.Id,
            AiRecognitionSource.Photo,
            new DateTime(2026, 3, 29, 10, 0, 0, DateTimeKind.Utc),
            "analysis",
            []);

        context.Users.Add(user);
        context.ImageAssets.AddRange(referencedAsset, unusedAsset);
        context.Meals.Add(meal);
        await context.SaveChangesAsync();

        var repository = new ImageAssetRepository(context.ImageAssets, new ImageAssetUsageQuery(context));

        bool isReferencedAssetInUse = await repository.IsAssetInUseAsync(referencedAsset.Id, CancellationToken.None);
        IReadOnlyList<ImageCleanupCandidate> unusedCandidates = await new ImageAssetUsageQuery(context).GetUnusedCandidatesOlderThanAsync(
            DateTime.UtcNow.AddDays(1),
            batchSize: 10,
            cancellationToken: CancellationToken.None);

        Assert.True(isReferencedAssetInUse);
        Assert.DoesNotContain(unusedCandidates, asset => asset.Id == referencedAsset.Id);
        Assert.Contains(unusedCandidates, asset => asset.Id == unusedAsset.Id);
    }
}
