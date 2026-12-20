using FoodDiary.Outbox.Infrastructure;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Audit.Infrastructure;
using FoodDiary.Email.Infrastructure;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Modules.Admin.Infrastructure;
using FoodDiary.Modules.Admin.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.FeatureRollouts.Domain.Entities;
using FoodDiary.Modules.FeatureRollouts.Infrastructure;
using FoodDiary.Modules.FeatureRollouts.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Admin.Infrastructure.Integrations;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.PersistenceModel;
using FoodDiary.ReadModel.Composition;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class SharedAdminContextCompositionIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task SharedSaveAndPurgePreserveAdminOwnershipAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider provider = CreateProvider(central);
        AdminDbContext owned = provider.GetRequiredService<AdminDbContext>();
        Type[] expectedOwnedTypes = [
            typeof(AdminImpersonationSession),
            typeof(AdminMcpOperation),
            typeof(AdminMcpQaAccount),
            typeof(BugAcknowledgementReceipt),
            typeof(DiaryFeedbackReceipt),
        ];
        Assert.Equal(expectedOwnedTypes, owned.Model.GetEntityTypes().Select(entity => entity.ClrType).OrderBy(type => type.Name, StringComparer.Ordinal));
        Assert.Same(central.Database.GetDbConnection(), owned.Database.GetDbConnection());
        FeatureRolloutsDbContext rollouts = provider.GetRequiredService<FeatureRolloutsDbContext>();
        Type[] expectedRolloutTypes = [typeof(FeatureRollout), typeof(FeatureTester)];
        Assert.Equal(expectedRolloutTypes, rollouts.Model.GetEntityTypes().Select(entity => entity.ClrType).OrderBy(type => type.Name, StringComparer.Ordinal));
        Assert.Same(central.Database.GetDbConnection(), rollouts.Database.GetDbConnection());
        var actor = User.Create($"admin-context-{Guid.NewGuid():N}@example.com", "hash");
        DateTimeOffset now = DateTimeOffset.UtcNow;
        var qaAccount = AdminMcpQaAccount.Reserve(1, actor.Id, now);
        var target = User.Create(qaAccount.Email, "hash");
        central.Users.AddRange(actor, target);
        IAdminImpersonationSessionWriteRepository repository = provider.GetRequiredService<IAdminImpersonationSessionWriteRepository>();
        await repository.AddAsync(AdminImpersonationSession.Start(actor.Id, target.Id, "Investigating support ticket",
            actorIpAddress: null, actorUserAgent: null, DateTime.UtcNow));
        IAdminMcpOperationRepository operations = provider.GetRequiredService<IAdminMcpOperationRepository>();
        var draft = AdminMcpOperation.Prepare(actor.Id, target.Id, target.Email, target.IsActive, target.SecurityVersion,
            targetManualPremiumEndsAtUtc: null, "Investigating support ticket", premiumEndsAtUtc: null, DateTimeOffset.UtcNow.AddMinutes(10));
        await operations.AddAsync(draft, CancellationToken.None);
        IAdminMcpQaAccountRepository qaAccounts = provider.GetRequiredService<IAdminMcpQaAccountRepository>();
        qaAccount.Apply(target.Id, now);
        await qaAccounts.AddAsync(qaAccount, CancellationToken.None);
        owned.DiaryFeedbackReceipts.Add(new DiaryFeedbackReceipt { UserId = target.Id, QueuedAtUtc = now.UtcDateTime });
        var rollout = new FeatureRollout("sample", "Testers");
        rollouts.FeatureRollouts.Add(rollout);
        rollouts.FeatureTesters.AddRange(new FeatureTester(actor.Id), new FeatureTester(target.Id));
        Assert.Empty(central.ChangeTracker.Entries<AdminImpersonationSession>());
        Assert.Empty(central.ChangeTracker.Entries<AdminMcpOperation>());
        Assert.Empty(central.ChangeTracker.Entries<AdminMcpQaAccount>());
        Assert.Empty(central.ChangeTracker.Entries<DiaryFeedbackReceipt>());
        Assert.Empty(central.ChangeTracker.Entries<FeatureRollout>());
        Assert.Empty(central.ChangeTracker.Entries<FeatureTester>());
        Assert.Same(rollout, Assert.Single(rollouts.ChangeTracker.Entries<FeatureRollout>()).Entity);
        Assert.Equal(2, rollouts.ChangeTracker.Entries<FeatureTester>().Count());
        Assert.Same(draft, Assert.Single(owned.ChangeTracker.Entries<AdminMcpOperation>()).Entity);
        Assert.Same(qaAccount, Assert.Single(owned.ChangeTracker.Entries<AdminMcpQaAccount>()).Entity);
        await provider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        Assert.Equal(1, (await provider.GetRequiredService<IAdminImpersonationSessionQuery>().GetPagedAsync(1, 10, search: null)).TotalItems);
        Assert.NotNull(await operations.FindAsync(actor.Id, draft.Id, CancellationToken.None));
        Assert.Equal(target.Id, (await qaAccounts.FindAsync(actor.Id, qaAccount.OperationId, CancellationToken.None))?.UserId);
        Assert.True(await owned.DiaryFeedbackReceipts.AnyAsync(receipt => receipt.UserId == target.Id));
        Assert.True(await rollouts.FeatureTesters.AnyAsync(tester => tester.UserId == target.Id));
        Assert.True(await rollouts.FeatureRollouts.AnyAsync(item => item.Key == rollout.Key && item.Mode == "Testers"));
        await using (IDbContextTransaction transaction = await central.Database.BeginTransactionAsync()) {
            IUserPurgeGuard guard = Assert.Single(provider.GetServices<IUserPurgeGuard>());
            Assert.True(await guard.CanPurgeAsync(target.Id, CancellationToken.None));
            foreach (IUserDataPurgeParticipant participant in provider.GetServices<IUserDataPurgeParticipant>()) {
                await participant.PurgeAsync(target.Id, reassignTarget: null, CancellationToken.None);
            }
            central.Users.Remove(target);
            await provider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
            await transaction.CommitAsync();
        }
        await using FoodDiaryDbContext read = databaseFixture.CreateDbContext(central.Database.GetConnectionString()!);
        Assert.False(await read.AdminImpersonationSessions.AnyAsync());
        Assert.False(await read.Set<AdminMcpOperation>().AnyAsync(item => item.Id == draft.Id));
        Assert.False(await read.Set<AdminMcpQaAccount>().AnyAsync(item => item.OperationId == qaAccount.OperationId));
        Assert.False(await read.Set<DiaryFeedbackReceipt>().AnyAsync(receipt => receipt.UserId == target.Id));
        Assert.False(await read.Set<FeatureTester>().AnyAsync(tester => tester.UserId == target.Id));
        Assert.True(await read.Set<FeatureTester>().AnyAsync(tester => tester.UserId == actor.Id));
        Assert.True(await read.Set<FeatureRollout>().AnyAsync(item => item.Key == rollout.Key && item.Mode == "Testers"));
        Assert.False(await read.Users.AnyAsync(user => user.Id == target.Id));
    }

    [RequiresDockerFact]
    public async Task InvalidSessionRollsBackReceiptAndCentralUserAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider provider = CreateProvider(central);
        var actor = User.Create($"admin-rollback-{Guid.NewGuid():N}@example.com", "hash");
        central.Users.Add(actor);
        await provider.GetRequiredService<IAdminImpersonationSessionWriteRepository>().AddAsync(
            AdminImpersonationSession.Start(actor.Id, UserId.New(), "Investigating support ticket",
                actorIpAddress: null, actorUserAgent: null, DateTime.UtcNow));
        var inboxId = Guid.NewGuid();
        await Assert.ThrowsAsync<DbUpdateException>(() => provider.GetRequiredService<IBugAcknowledgementReceipts>()
            .RecordAsync(inboxId, CancellationToken.None));
        await using FoodDiaryDbContext read = databaseFixture.CreateDbContext(central.Database.GetConnectionString()!);
        Assert.False(await read.Users.AnyAsync(user => user.Id == actor.Id));
        Assert.False(await read.Set<BugAcknowledgementReceipt>().AnyAsync(item => item.InboxId == inboxId));
    }

    [RequiresDockerFact]
    public async Task ReceiptSavesImmediatelyAndDuplicateLeavesContextUsableAsync() {
        await using FoodDiaryDbContext central = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider provider = CreateProvider(central);
        IBugAcknowledgementReceipts receipts = provider.GetRequiredService<IBugAcknowledgementReceipts>();
        var inboxId = Guid.NewGuid();
        await receipts.RecordAsync(inboxId, CancellationToken.None);
        await using FoodDiaryDbContext read = databaseFixture.CreateDbContext(central.Database.GetConnectionString()!);
        Assert.True(await read.Set<BugAcknowledgementReceipt>().AnyAsync(item => item.InboxId == inboxId));
        provider.GetRequiredService<AdminDbContext>().ChangeTracker.Clear();
        await receipts.RecordAsync(inboxId, CancellationToken.None);
        var nextId = Guid.NewGuid();
        await receipts.RecordAsync(nextId, CancellationToken.None);
        Assert.True(await receipts.ContainsAsync(nextId, CancellationToken.None));
        Assert.Equal(1, await read.Set<BugAcknowledgementReceipt>().CountAsync(item => item.InboxId == inboxId));
        Assert.Empty(central.ChangeTracker.Entries<BugAcknowledgementReceipt>());
    }

    private static ServiceProvider CreateProvider(FoodDiaryDbContext context) {
        var services = new ServiceCollection();
        IConfiguration configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["MailInboxClient:BaseUrl"] = "http://localhost:5098",
        }).Build();
        services.AddInfrastructure(configuration).AddOutboxProcessing(configuration).AddAuditInfrastructure().AddEmailInfrastructure().AddOutboxReplayManagement();
        services.AddSingleton(context);
        services.AddSingleton<SharedPersistenceDbContext>(context);
        services.AddSingleton<IDomainEventPublisher, NoEvents>();
        services.AddAdminPersistence().AddFeatureRolloutsPersistence();
        services.AddReadModelComposition();
        services.AddAdminMailInboxIntegration(configuration);
        return services.BuildServiceProvider();
    }

    [ExcludeFromCodeCoverage]
    private sealed class NoEvents : IDomainEventPublisher {
        public Task PublishAsync(IDomainEvent domainEvent, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
