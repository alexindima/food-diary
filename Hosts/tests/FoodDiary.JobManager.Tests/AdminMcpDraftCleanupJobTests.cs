using FoodDiary.JobManager.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Commands.CleanupAdminMcpDrafts;
using NSubstitute;

namespace FoodDiary.JobManager.Tests;

[ExcludeFromCodeCoverage]
public sealed class AdminMcpDraftCleanupJobTests {
    [Fact]
    public async Task Execute_DispatchesOneBoundedCleanupForDraftsExpiredAtLeast24HoursAgo() {
        var now = new DateTime(2030, 1, 2, 3, 45, 0, DateTimeKind.Utc);
        ISender sender = Substitute.For<ISender>();
        using var tracker = new JobExecutionStateTracker();
        var job = new AdminMcpDraftCleanupJob(sender, new JobExecutionObserver(new FixedClock(now), tracker));
        using var cancellation = new CancellationTokenSource();

        await job.Execute(cancellation.Token);

        await sender.Received(1).Send(new CleanupAdminMcpDraftsCommand(new DateTimeOffset(now).AddHours(-24), 500, 20), cancellation.Token);
        Assert.Equal(now, tracker.GetSnapshot("admin.mcp_drafts_cleanup")?.LastSucceededAtUtc);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedClock(DateTime now) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(now);
    }
}
