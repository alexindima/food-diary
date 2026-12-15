using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class ClientTaskTimestampTests {
    private static readonly DateTime Now = new(2026, 8, 19, 8, 0, 0, DateTimeKind.Utc);

    [Fact]
    public void StatusChangedAtUtc_AdvancesOnlyOnStatusChangesAtDatabasePrecision() {
        var task = ClientTask.Create(UserId.New(), UserId.New(), "Task", details: null, dueAtUtc: null);
        Assert.Null(task.StatusChangedAtUtc);
        task.Complete();
        DateTime completed = Assert.IsType<DateTime>(task.StatusChangedAtUtc);
        task.Complete();
        Assert.Equal(completed, task.StatusChangedAtUtc);
        task.Reopen();
        DateTime reopened = Assert.IsType<DateTime>(task.StatusChangedAtUtc);
        task.MarkDueReminderSent(Now);
        task.Reopen();
        Assert.Equal(reopened, task.StatusChangedAtUtc);
        task.Cancel();
        DateTime canceled = Assert.IsType<DateTime>(task.StatusChangedAtUtc);
        task.Cancel();

        Assert.Equal(canceled, task.StatusChangedAtUtc);
        Assert.True(completed < reopened && reopened < canceled);
        Assert.All(new[] { completed, reopened, canceled }, value => {
            Assert.Equal(DateTimeKind.Utc, value.Kind);
            Assert.Equal(0, value.Ticks % TimeSpan.TicksPerMicrosecond);
        });
    }

    [Fact]
    public void ClientTask_RejectsUnspecifiedDomainTimestamps() {
        Assert.Throws<ArgumentOutOfRangeException>(() => ClientTask.Create(
            UserId.New(),
            UserId.New(),
            "Task",
            details: null,
            new DateTime(2026, 8, 20)));

        var task = ClientTask.Create(
            UserId.New(),
            UserId.New(),
            "Task",
            details: null,
            Now.AddDays(1));

        Assert.Throws<ArgumentOutOfRangeException>(() => task.MarkDueReminderSent(new DateTime(2026, 8, 20)));
        Assert.Null(task.DueReminderSentAtUtc);
    }
}
