using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore.Storage;
using FoodDiary.Outbox.Infrastructure.Persistence;
using FoodDiary.Modules.Gamification.Infrastructure.Persistence;
using FoodDiary.Outbox.Management.Contracts.Common.Abstractions.Outbox;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Gamification.PersistenceModel.Achievements;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Gamification.Infrastructure.Tests.Persistence;

[ExcludeFromCodeCoverage]
public sealed class OutboxReplayStreamTests {
    [Fact]
    public async Task Adapter_PreservesProjectionTrackingFiltersAndBoundedList() {
        DateTime now = new(2026, 9, 3, 10, 0, 0, DateTimeKind.Utc);
        await using FoodDiaryDbContext context = new(new DbContextOptionsBuilder<FoodDiaryDbContext>().UseInMemoryDatabase(Guid.NewGuid().ToString(), new InMemoryDatabaseRoot()).Options);
        var services = new ServiceCollection();
        services.AddSingleton(context);
        services.AddSingleton<IModuleContextFactory>(context);
        services.AddGamificationModule();
        services.AddGamificationModule();
        await using ServiceProvider provider = services.BuildServiceProvider();
        IOutboxReplayStream stream = Assert.Single(provider.GetServices<IOutboxReplayStream>());
        GamificationDbContext owned = provider.GetRequiredService<GamificationDbContext>();
        Assert.Equal(ServiceLifetime.Scoped, Assert.Single(services, descriptor => descriptor.ServiceType == typeof(IOutboxReplayStream)).Lifetime);
        Assert.Equal("achievement_evaluation", stream.Name);
        Assert.Equal(3, stream.Order);
        Assert.Null(stream.ReplayRejectionReason);
        var message = AchievementEvaluationOutboxMessage.Create(UserId.New(), now.AddMinutes(-3));
        message.MarkDeadLettered("failure", now);
        context.Add(message);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        owned.ChangeTracker.Clear();

        OutboxDeadLetterMessageModel listed = Assert.Single(await stream.ListAsync(1));
        Assert.Empty(owned.ChangeTracker.Entries());
        Assert.Multiple(
            () => Assert.Equal(message.Id, listed.MessageId),
            () => Assert.Equal(message.UserId.Value.ToString(), listed.Summary),
            () => Assert.Equal("failure", listed.LastError),
            () => Assert.Equal(1, listed.AttemptCount));
        Assert.Null(await stream.FindAsync(Guid.NewGuid(), forUpdate: false));
        Assert.Empty(owned.ChangeTracker.Entries());
        OutboxReplayEntry? found = await stream.FindAsync(message.Id, forUpdate: false);
        Assert.NotNull(found);
        Assert.Same(owned.ChangeTracker.Entries<AchievementEvaluationOutboxMessage>().Single().Entity, found.Message);
        Assert.Equal(EntityState.Unchanged, owned.Entry(found.Message).State);
        Assert.Equal(listed.Summary, found.Summary);
        Assert.Equal(listed.LastError, found.LastError);

        var active = AchievementEvaluationOutboxMessage.Create(UserId.New(), now.AddMinutes(-3));
        var processed = AchievementEvaluationOutboxMessage.Create(UserId.New(), now.AddMinutes(-3));
        processed.MarkDeadLettered("processed", now.AddMinutes(1));
        processed.MarkProcessed(now.AddMinutes(2));
        var newer = AchievementEvaluationOutboxMessage.Create(UserId.New(), now.AddMinutes(-4));
        newer.MarkDeadLettered("second failure", now.AddSeconds(30));
        context.AddRange(active, processed, newer);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        owned.ChangeTracker.Clear();
        Assert.Equal(newer.Id, Assert.Single(await stream.ListAsync(1)).MessageId);
        Assert.Equal(new[] { newer.Id, message.Id }, (await stream.ListAsync(2)).Select(item => item.MessageId));
        Assert.Equal(new[] { newer.Id, message.Id }, (await stream.ListAsync(10)).Select(item => item.MessageId));
        Assert.Empty(owned.ChangeTracker.Entries());
        OutboxReplayEntry? activeEntry = await stream.FindAsync(active.Id, forUpdate: false);
        Assert.NotNull(activeEntry);
        Assert.Equal(active.Id, activeEntry.Message.Id);
        Assert.Equal(EntityState.Unchanged, owned.Entry(activeEntry.Message).State);
        context.ChangeTracker.Clear();
        owned.ChangeTracker.Clear();
        Assert.Null(await stream.FindAsync(Guid.NewGuid(), forUpdate: false));
        Assert.Empty(owned.ChangeTracker.Entries());
    }
}
