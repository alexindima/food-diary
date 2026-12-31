using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class ClientTaskInvariantTests {
    [Fact]
    public void Create_RejectsEmptyParticipants() {
        Assert.Multiple(
            () => Assert.Throws<ArgumentException>(() =>
                ClientTask.Create(
                    dietologistUserId: UserId.Empty,
                    clientUserId: UserId.New(),
                    title: "Task",
                    details: null,
                    dueAtUtc: null)),
            () => Assert.Throws<ArgumentException>(() =>
                ClientTask.Create(
                    dietologistUserId: UserId.New(),
                    clientUserId: UserId.Empty,
                    title: "Task",
                    details: null,
                    dueAtUtc: null)));
    }

    [Fact]
    public void CancelledTask_CannotBeCompletedOrReopened() {
        var task = ClientTask.Create(
            UserId.New(),
            UserId.New(),
            "Task",
            details: null,
            dueAtUtc: null);
        task.Cancel();

        Assert.Multiple(
            () => Assert.Throws<InvalidOperationException>(task.Complete),
            () => Assert.Throws<InvalidOperationException>(task.Reopen));
    }

    [Fact]
    public void Create_NormalizesValuesAndStartsOpen() {
        var task = ClientTask.Create(
            UserId.New(),
            UserId.New(),
            "  Add protein  ",
            "  Include breakfast  ",
            DateTime.SpecifyKind(new DateTime(2026, 7, 27), DateTimeKind.Utc));

        Assert.Multiple(
            () => Assert.Equal("Add protein", task.Title),
            () => Assert.Equal("Include breakfast", task.Details),
            () => Assert.Equal(ClientTaskStatus.Open, task.Status));
    }

    [Fact]
    public void CompleteAndReopen_ChangeStatus() {
        var task = ClientTask.Create(
            UserId.New(),
            UserId.New(),
            "Task",
            details: null,
            dueAtUtc: null);

        task.Complete();
        Assert.Equal(ClientTaskStatus.Completed, task.Status);

        task.Reopen();
        Assert.Equal(ClientTaskStatus.Open, task.Status);
    }

    [Fact]
    public void Cancel_PreservesCompletionUntilClientReopens() {
        var task = ClientTask.Create(UserId.New(), UserId.New(), "Task", details: null, dueAtUtc: null);
        task.Complete();
        DateTime? completedAt = task.StatusChangedAtUtc;

        Assert.Throws<InvalidOperationException>(task.Cancel);
        Assert.Multiple(
            () => Assert.Equal(ClientTaskStatus.Completed, task.Status),
            () => Assert.Equal(completedAt, task.StatusChangedAtUtc));

        task.Reopen();
        task.Cancel();
        Assert.Equal(ClientTaskStatus.Cancelled, task.Status);
    }

    [Fact]
    public void Cancel_BlocksLaterClientChanges() {
        var task = ClientTask.Create(
            UserId.New(),
            UserId.New(),
            "Task",
            details: null,
            dueAtUtc: null);

        task.Cancel();

        Assert.Equal(ClientTaskStatus.Cancelled, task.Status);
        Assert.Throws<InvalidOperationException>(task.Complete);
        Assert.Throws<InvalidOperationException>(task.Reopen);
    }

    [Fact]
    public void MarkDueReminderSent_IsIdempotent() {
        var task = ClientTask.Create(
            UserId.New(),
            UserId.New(),
            "Task",
            details: null,
            dueAtUtc: DateTime.UtcNow.AddDays(1));
        DateTime first = DateTime.UtcNow;

        task.MarkDueReminderSent(first);
        task.MarkDueReminderSent(first.AddHours(1));

        Assert.Equal(first, task.DueReminderSentAtUtc);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void Create_WithMissingTitle_Throws(string title) {
        Assert.Throws<ArgumentException>(() =>
            ClientTask.Create(UserId.New(), UserId.New(), title, details: null, dueAtUtc: null));
    }
}
