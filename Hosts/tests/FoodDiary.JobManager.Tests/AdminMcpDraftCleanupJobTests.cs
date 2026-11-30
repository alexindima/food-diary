using FoodDiary.JobManager.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Commands.CleanupAdminMcpDrafts;
using NSubstitute;

namespace FoodDiary.JobManager.Tests;

[ExcludeFromCodeCoverage]
public sealed class AdminMcpDraftCleanupJobTests {
    private const string JobName = "admin.mcp_drafts_cleanup";

    [Fact]
    public async Task Execute_DispatchesOneBoundedCleanupForDraftsExpiredAtLeast24HoursAgo() {
        var now = new DateTime(2030, 1, 2, 3, 45, 0, DateTimeKind.Utc);
        ISender sender = Substitute.For<ISender>();
        using var tracker = new JobExecutionStateTracker();
        var job = new AdminMcpDraftCleanupJob(sender, new JobExecutionObserver(new FixedClock(now), tracker));
        using var cancellation = new CancellationTokenSource();

        await job.Execute(cancellation.Token);

        await sender.Received(1).Send(new CleanupAdminMcpDraftsCommand(new DateTimeOffset(now).AddHours(-24), 500, 20), cancellation.Token);
        Assert.Equal(now, tracker.GetSnapshot(JobName)?.LastSucceededAtUtc);
    }

    [Fact]
    public async Task Execute_WhenCanceled_DoesNotDispatchOrRecordAFailure() {
        var now = new DateTime(2030, 1, 2, 3, 45, 0, DateTimeKind.Utc);
        ISender sender = Substitute.For<ISender>();
        using var tracker = new JobExecutionStateTracker();
        var job = new AdminMcpDraftCleanupJob(sender, new JobExecutionObserver(new FixedClock(now), tracker));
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
    public async Task Execute_WhenCleanupFails_RecordsFailureAndPropagatesItForRetry() {
        var now = new DateTime(2030, 1, 2, 3, 45, 0, DateTimeKind.Utc);
        ISender sender = Substitute.For<ISender>();
        using var tracker = new JobExecutionStateTracker();
        var job = new AdminMcpDraftCleanupJob(sender, new JobExecutionObserver(new FixedClock(now), tracker));
        var failure = new InvalidOperationException("Synthetic cleanup failure");
        sender.Send(Arg.Any<CleanupAdminMcpDraftsCommand>(), CancellationToken.None).Returns(Task.FromException<int>(failure));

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
