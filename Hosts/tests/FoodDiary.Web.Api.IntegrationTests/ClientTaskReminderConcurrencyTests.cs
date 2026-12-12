using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class ClientTaskReminderConcurrencyTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders.SendClientTaskRemindersCommand")]
    public async Task ConcurrentReminders_RecheckClosedTasksAndCommitOpenTasksOnlyOnceAsync(bool cancel) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using FoodDiaryDbContext db = TransactionWait.CreateWriter(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>());
        DateTime now = DateTime.UtcNow;
        var owner = User.Create($"owner-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"other-{Guid.NewGuid():N}@example.com", "hash");
        var closed = ClientTask.Create(owner.Id, client.Id, "Closing", details: null, now.AddHours(1));
        var open = ClientTask.Create(owner.Id, other.Id, "Open", details: null, now.AddHours(2));
        db.AddRange(owner, client, other, closed, open);
        await db.SaveChangesAsync();

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        CancellationToken token = timeout.Token;
        await using IDbContextTransaction edit = await db.Database.BeginTransactionAsync(token);
        if (cancel) {
            closed.Cancel();
        } else {
            closed.Complete();
        }
        await db.SaveChangesAsync(token);

        Task<int> first = DispatchAsync(token);
        Task<int> second = DispatchAsync(token);
        bool blocked = false;
        try {
            blocked = await TransactionWait.ObserveAsync(db, Task.WhenAny(first, second), token);
        } finally {
            await edit.CommitAsync(token);
        }

        int[] processed = await Task.WhenAll(first, second);
        Assert.True(blocked, "The reminder query must wait for the uncommitted status change.");
        Assert.Equal([0, 1], processed.Order());
        Assert.Equal(0, await DispatchAsync(token));
        Assert.Null((await db.ClientTasks.AsNoTracking().SingleAsync(task => task.Id == closed.Id, token)).DueReminderSentAtUtc);
        Assert.NotNull((await db.ClientTasks.AsNoTracking().SingleAsync(task => task.Id == open.Id, token)).DueReminderSentAtUtc);
        Assert.False(await db.Notifications.AnyAsync(n => n.UserId == client.Id && n.Type == NotificationTypes.ClientTaskDueSoon, token));
        Assert.Equal(1, await db.Notifications.CountAsync(n => n.UserId == other.Id && n.Type == NotificationTypes.ClientTaskDueSoon, token));

        async Task<int> DispatchAsync(CancellationToken cancellationToken) {
            await using AsyncServiceScope worker = factory.Services.CreateAsyncScope();
            return await worker.ServiceProvider.GetRequiredService<ISender>()
                .Send(new SendClientTaskRemindersCommand(now), cancellationToken);
        }
    }
}
