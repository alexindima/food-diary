using FoodDiary.Modules.Fasting.Infrastructure;
using FoodDiary.Modules.WeeklyGoals.Infrastructure;
using FoodDiary.Modules.Dietologist.Infrastructure;
using FoodDiary.Modules.Gamification.PersistenceModel.Achievements;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Images.Domain.ValueObjects;
using FoodDiary.Modules.Users.Infrastructure;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Notifications.Infrastructure;
using FoodDiary.Outbox.Infrastructure;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Audit.Infrastructure;
using FoodDiary.Email.Infrastructure;
using FoodDiary.Modules.Gamification.Infrastructure;
using FoodDiary.Mediator;
using FoodDiary.Modules.Gamification.Contracts.Commands.ReconcileAchievements;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Modules.Users.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using Microsoft.Extensions.Logging.Abstractions;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Contracts.Achievements.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Modules.Notifications.Application;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;

using FoodDiary.Modules.Gamification.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Infrastructure;
using FoodDiary.Modules.Images.Infrastructure.Persistence;

using FoodDiary.Modules.Notifications.Infrastructure.Persistence;
using FoodDiary.ReadModel.Composition;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed partial class SharedDeliveryContextsIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task SharedSaveAndProcessorsUseOwnedModelsAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider provider = CreateProvider(central);
        NotificationsDbContext notifications = provider.GetRequiredService<NotificationsDbContext>();
        ImagesDbContext images = provider.GetRequiredService<ImagesDbContext>();
        GamificationDbContext achievements = provider.GetRequiredService<GamificationDbContext>();
        Assert.Equal(3, notifications.Model.GetEntityTypes().Count());
        Assert.Equal(2, images.Model.GetEntityTypes().Count());
        Assert.Equal(3, achievements.Model.GetEntityTypes().Count());
        Assert.Same(central.Database.GetDbConnection(), notifications.Database.GetDbConnection());
        Assert.Same(central.Database.GetDbConnection(), images.Database.GetDbConnection());
        Assert.Same(central.Database.GetDbConnection(), achievements.Database.GetDbConnection());
        var user = User.Create($"delivery-{Guid.NewGuid():N}@example.com", "hash");
        central.Users.Add(user);
        var notification = Notification.Create(user.Id, "test", "{}");
        await provider.GetRequiredService<INotificationWriteRepository>().AddAsync(notification);
        await provider.GetRequiredService<INotificationWebPushOutbox>().EnqueueAsync(notification.Id);
        await provider.GetRequiredService<IImageAssetWriteRepository>().AddAsync(ImageAsset.Create(user.Id, "owned-image", "https://example.com/image"));
        await provider.GetRequiredService<IImageObjectDeletionOutbox>().EnqueueAsync(ObjectStorageKey.FromStoredValue("old-image"), isConfirmed: true);
        Assert.Empty(central.ChangeTracker.Entries<Notification>());
        Assert.Empty(central.ChangeTracker.Entries<ImageAsset>());
        await Assert.ThrowsAsync<InvalidOperationException>(() => provider.GetRequiredService<IImageObjectDeletionOutboxProcessor>().ProcessDueAsync(1));
        await provider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        await provider.GetRequiredService<IAchievementEvaluationOutbox>().EnqueueAsync(user.Id);
        Assert.Equal(1, await provider.GetRequiredService<INotificationWebPushOutboxProcessor>().ProcessDueAsync(1));
        Assert.Equal(1, await provider.GetRequiredService<IImageObjectDeletionOutboxProcessor>().ProcessDueAsync(1));
        Assert.Equal(1, await provider.GetRequiredService<IAchievementEvaluationOutboxProcessor>().ProcessDueAsync(1));
        Assert.NotNull((await central.NotificationWebPushOutbox.AsNoTracking().SingleAsync()).ProcessedOnUtc);
        Assert.NotNull((await central.ImageObjectDeletionOutbox.AsNoTracking().SingleAsync()).ProcessedOnUtc);
        Assert.NotNull((await central.AchievementEvaluationOutbox.AsNoTracking().SingleAsync()).ProcessedOnUtc);
    }

    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ImageReassignmentFollowsCallerRollbackAndCommitAsync(bool resolveBeforeTransaction) {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"image-owner-{Guid.NewGuid():N}@example.com", "hash");
        var target = User.Create($"image-target-{Guid.NewGuid():N}@example.com", "hash");
        var foreignOwner = User.Create($"foreign-image-owner-{Guid.NewGuid():N}@example.com", "hash");
        var selected = ImageAsset.Create(owner.Id, "selected", "https://example.com/selected");
        var untouched = ImageAsset.Create(owner.Id, "untouched", "https://example.com/untouched");
        var foreignAsset = ImageAsset.Create(foreignOwner.Id, "foreign", "https://example.com/foreign");
        central.Users.AddRange(owner, target, foreignOwner);
        central.ImageAssets.AddRange(selected, untouched, foreignAsset);
        await central.SaveChangesAsync();
        central.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(central);
        IImageAssetOwnershipService? service = resolveBeforeTransaction
            ? provider.GetRequiredService<IImageAssetOwnershipService>()
            : null;
        await using (IDbContextTransaction transaction = await central.Database.BeginTransactionAsync()) {
            service ??= provider.GetRequiredService<IImageAssetOwnershipService>();
            await service.ReassignAsync([selected.Id, foreignAsset.Id], owner.Id, target.Id, CancellationToken.None);
            Assert.Equal(target.Id, await central.ImageAssets.Where(asset => asset.Id == selected.Id).Select(asset => asset.UserId).SingleAsync());
            Assert.Equal(owner.Id, await central.ImageAssets.Where(asset => asset.Id == untouched.Id).Select(asset => asset.UserId).SingleAsync());
            Assert.Equal(foreignOwner.Id, await central.ImageAssets.Where(asset => asset.Id == foreignAsset.Id).Select(asset => asset.UserId).SingleAsync());
            await transaction.RollbackAsync();
        }
        Assert.Equal(owner.Id, await central.ImageAssets.Where(asset => asset.Id == selected.Id).Select(asset => asset.UserId).SingleAsync());
        await using (IDbContextTransaction transaction = await central.Database.BeginTransactionAsync()) {
            await service.ReassignAsync([selected.Id, foreignAsset.Id], owner.Id, target.Id, CancellationToken.None);
            await transaction.CommitAsync();
        }
        await using FoodDiaryDbContext read = databaseFixture.CreateDbContext(central.Database.GetConnectionString()!);
        Assert.Equal(target.Id, await read.ImageAssets.Where(asset => asset.Id == selected.Id).Select(asset => asset.UserId).SingleAsync());
        Assert.Equal(owner.Id, await read.ImageAssets.Where(asset => asset.Id == untouched.Id).Select(asset => asset.UserId).SingleAsync());
        Assert.Equal(foreignOwner.Id, await read.ImageAssets.Where(asset => asset.Id == foreignAsset.Id).Select(asset => asset.UserId).SingleAsync());
        Assert.Empty(central.ChangeTracker.Entries());
        Assert.Empty(provider.GetRequiredService<ImagesDbContext>().ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task ReferencedImageRollsBackDeletionAndOutboxAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"image-fence-{Guid.NewGuid():N}@example.com", "hash");
        var image = ImageAsset.Create(user.Id, "referenced", "https://example.com/image");
        central.Users.Add(user);
        central.ImageAssets.Add(image);
        central.Products.Add(Product.Create(user.Id, "Reference", MeasurementUnit.G, 100, 100, 10, 1, 1, 1, 1, 0, imageAssetId: image.Id));
        await central.SaveChangesAsync();
        central.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(central);
        IImageAssetWriteRepository repository = provider.GetRequiredService<IImageAssetWriteRepository>();
        Assert.True(await repository.IsAssetInUseAsync(image.Id));
        Assert.Empty(await provider.GetRequiredService<IImageAssetUsageQuery>().GetUnusedCandidatesOlderThanAsync(DateTime.UtcNow.AddDays(1), 10));
        await repository.DeleteAsync(image);
        await provider.GetRequiredService<IImageObjectDeletionOutbox>().EnqueueAsync(ObjectStorageKey.FromStoredValue(image.ObjectKey));
        await Assert.ThrowsAsync<DbUpdateException>(() => provider.GetRequiredService<IUnitOfWork>().SaveChangesAsync());
        await using FoodDiaryDbContext read = databaseFixture.CreateDbContext(central.Database.GetConnectionString()!);
        Assert.True(await read.ImageAssets.AnyAsync(item => item.Id == image.Id));
        Assert.Empty(await read.ImageObjectDeletionOutbox.ToListAsync());
    }

    [RequiresDockerFact]
    public async Task AchievementEnqueueFollowsLateTransactionAndCoalescesAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"achievement-tx-{Guid.NewGuid():N}@example.com", "hash");
        central.Users.Add(user);
        await central.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(central);
        IAchievementEvaluationOutbox outbox = provider.GetRequiredService<IAchievementEvaluationOutbox>();
        await using (IDbContextTransaction transaction = await central.Database.BeginTransactionAsync()) {
            await outbox.EnqueueAsync(user.Id);
            await transaction.RollbackAsync();
        }
        Assert.Empty(await central.AchievementEvaluationOutbox.AsNoTracking().ToListAsync());
        await outbox.EnqueueAsync(user.Id);
        await outbox.EnqueueAsync(user.Id);
        Assert.Equal(2, (await central.AchievementEvaluationOutbox.AsNoTracking().SingleAsync()).Revision);
    }

    [RequiresDockerFact]
    public async Task UserPurgeCommitsOwnerDeletionOutboxAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"delivery-purge-{Guid.NewGuid():N}@example.com", "hash");
        central.Users.Add(user);
        central.ImageAssets.Add(ImageAsset.Create(user.Id, "purged-image", "https://example.com/image"));
        await central.SaveChangesAsync();
        user.MarkDeleted(DateTime.UtcNow.AddDays(-10));
        await central.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(central);
        var cleanup = new UserCleanupService(provider.GetRequiredService<UsersDbContext>(), provider.GetServices<IUserDataPurgeParticipant>(),
            NullLogger<UserCleanupService>.Instance,
            provider.GetRequiredService<IModuleTransactionCoordinator>(),
            provider.GetRequiredService<IModuleScopeGuard>());
        Assert.Equal(1, (await cleanup.CleanupDeletedUsersAsync(DateTime.UtcNow.AddDays(-1), 10, reassignUserId: null)).RemovedCount);
        await using FoodDiaryDbContext read = databaseFixture.CreateDbContext(central.Database.GetConnectionString()!);
        Assert.False(await read.Users.AnyAsync(item => item.Id == user.Id));
        Assert.False(await read.ImageAssets.AnyAsync(item => item.UserId == user.Id));
        Assert.Equal(2, await read.ImageObjectDeletionOutbox.CountAsync());
    }

    [RequiresDockerFact]
    public async Task AchievementProcessorRequeuesConcurrentOwnerRevisionAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"delivery-revision-{Guid.NewGuid():N}@example.com", "hash");
        central.Users.Add(user);
        await central.SaveChangesAsync();
        ISender handler = Substitute.For<ISender>();
        handler.Send(Arg.Is<ReconcileAchievementsCommand>(q => q.UserId == user.Id), Arg.Any<CancellationToken>()).Returns(async _ => {
            await using FoodDiaryDbContext concurrent = databaseFixture.CreateDbContext(central.Database.GetConnectionString()!);
            await using ServiceProvider producer = CreateProvider(concurrent);
            await producer.GetRequiredService<IAchievementEvaluationOutbox>().EnqueueAsync(user.Id);
            return (DateTime?)DateTime.UtcNow.AddDays(1);
        });
        await using ServiceProvider provider = CreateProvider(central, handler);
        await provider.GetRequiredService<IAchievementEvaluationOutbox>().EnqueueAsync(user.Id);
        Assert.Equal(0, await provider.GetRequiredService<IAchievementEvaluationOutboxProcessor>().ProcessDueAsync(1));
        AchievementEvaluationOutboxMessage message =
            await central.AchievementEvaluationOutbox.AsNoTracking().SingleAsync();
        Assert.Equal(2, message.Revision);
        Assert.Null(message.ProcessedOnUtc);
        Assert.Null(message.LockedBy);
    }

    private static ServiceProvider CreateProvider(FoodDiaryDbContext context, ISender? reconciliation = null) {
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().Build()).AddOutboxProcessing(new ConfigurationBuilder().Build()).AddAuditInfrastructure().AddEmailInfrastructure().AddOutboxReplayManagement();
        services.AddUsersPersistence();
        services.AddSingleton(context);
        services.AddSingleton<SharedPersistenceDbContext>(context);
        services.AddSingleton<IDomainEventPublisher, NoEvents>();
        services.AddNotificationsModule().AddNotificationsPersistence();
        services.AddFastingModule();
        services.AddWeeklyGoalsModule();
        services.AddDietologistModule();
        services.AddImagesInfrastructure();
        services.AddGamificationModule();
        services.AddReadModelComposition();
        IWebPushNotificationSender webPush = Substitute.For<IWebPushNotificationSender>();
        webPush.SendBatchAsync(Arg.Any<Notification>(), Arg.Any<IReadOnlySet<Guid>>(), Arg.Any<CancellationToken>())
            .Returns(WebPushDeliveryOutcome.Skipped);
        services.AddSingleton(webPush);
        services.AddSingleton(Substitute.For<IImageStorageService>());
        services.AddSingleton(reconciliation ?? Substitute.For<ISender>());
        return services.BuildServiceProvider();
    }

    [ExcludeFromCodeCoverage]
    private sealed class NoEvents : IDomainEventPublisher {
        public Task PublishAsync(IDomainEvent domainEvent, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
