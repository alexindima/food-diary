using FoodDiary.JobManager.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Notifications.Contracts.Commands.SendPersonalReminders;
using NSubstitute;

namespace FoodDiary.JobManager.Tests;

[ExcludeFromCodeCoverage]
public sealed class PersonalReminderJobTests {
    private const string JobName = "notifications.personal_reminders";

    [Fact]
    public async Task Execute_DispatchesOnceWithTheJobCancellationToken() {
        var now = new DateTime(2030, 1, 2, 3, 45, 0, DateTimeKind.Utc);
        ISender sender = Substitute.For<ISender>();
        using var tracker = new JobExecutionStateTracker();
        var job = new PersonalReminderJob(sender, new JobExecutionObserver(new FixedClock(now), tracker));
        using var cancellation = new CancellationTokenSource();

        await job.Execute(cancellation.Token);

        await sender.Received(1).Send(Arg.Any<SendPersonalRemindersCommand>(), cancellation.Token);
        Assert.Equal(now, tracker.GetSnapshot(JobName)?.LastSucceededAtUtc);
    }

    [Fact]
    public async Task Execute_WhenCanceled_DoesNotDispatchOrRecordAFailure() {
        var now = new DateTime(2030, 1, 2, 3, 45, 0, DateTimeKind.Utc);
        ISender sender = Substitute.For<ISender>();
        using var tracker = new JobExecutionStateTracker();
        var job = new PersonalReminderJob(sender, new JobExecutionObserver(new FixedClock(now), tracker));
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();

        OperationCanceledException error = await Assert.ThrowsAnyAsync<OperationCanceledException>(() => job.Execute(cancellation.Token));

        JobExecutionStateSnapshot? snapshot = tracker.GetSnapshot(JobName);
        Assert.NotNull(snapshot);
        Assert.Multiple(
            () => Assert.Equal(cancellation.Token, error.CancellationToken),
            () => Assert.Empty(sender.ReceivedCalls()),
            () => Assert.Null(snapshot.Value.LastSucceededAtUtc),
            () => Assert.Null(snapshot.Value.LastFailedAtUtc),
            () => Assert.Equal(0, snapshot.Value.ConsecutiveFailures));
    }

    [Fact]
    public async Task Execute_WhenSchedulingFails_RecordsFailureAndPropagatesItForRetry() {
        var now = new DateTime(2030, 1, 2, 3, 45, 0, DateTimeKind.Utc);
        ISender sender = Substitute.For<ISender>();
        using var tracker = new JobExecutionStateTracker();
        var job = new PersonalReminderJob(sender, new JobExecutionObserver(new FixedClock(now), tracker));
        var failure = new InvalidOperationException("Synthetic scheduling failure");
        sender.Send(Arg.Any<SendPersonalRemindersCommand>(), CancellationToken.None).Returns(Task.FromException<int>(failure));

        InvalidOperationException actual = await Assert.ThrowsAsync<InvalidOperationException>(() => job.Execute());

        JobExecutionStateSnapshot? snapshot = tracker.GetSnapshot(JobName);
        Assert.NotNull(snapshot);
        Assert.Multiple(
            () => Assert.Same(failure, actual),
            () => Assert.Null(snapshot.Value.LastSucceededAtUtc),
            () => Assert.Equal(now, snapshot.Value.LastFailedAtUtc),
            () => Assert.Equal(1, snapshot.Value.ConsecutiveFailures));
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedClock(DateTime now) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(now);
    }
}
