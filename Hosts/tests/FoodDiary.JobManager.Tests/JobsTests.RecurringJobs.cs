using FoodDiary.JobManager.Services;
using Hangfire.Common;
using Hangfire.Storage;
using Hangfire;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Tests;

public sealed partial class JobsTests {
    [Fact]
    public async Task WeeklyPool_DoesNotCancelOtherTransfersWhenOneWorkerFails() {
        int started = 0;
        int completed = 0;
        var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        async Task<bool> ProcessAsync(CancellationToken token) {
            int index = Interlocked.Increment(ref started);
            if (index == 3) {
                ready.SetResult();
                throw new IOException("One worker failed.");
            }
            await ready.Task.WaitAsync(token);
            token.ThrowIfCancellationRequested();
            Interlocked.Increment(ref completed);
            return false;
        }

        await Assert.ThrowsAsync<IOException>(() => WeeklyNutritionAnalysisProcessingJob.DrainAsync(ProcessAsync, CancellationToken.None));
        Assert.Equal(2, completed);
    }

    [Theory]
    [InlineData(100)]
    [InlineData(1000)]
    public async Task WeeklyPool_RefillsWithoutExceedingThreeActiveRequests(int users) {
        int pending = users;
        int active = 0;
        var saturated = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var resume = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        Task<int> cycle = WeeklyNutritionAnalysisProcessingJob.DrainAsync(async token => {
            if (Interlocked.Decrement(ref pending) < 0) {
                return false;
            }
            int concurrent = Interlocked.Increment(ref active);
            Assert.InRange(concurrent, 1, 3);
            if (concurrent == 3) {
                saturated.TrySetResult();
            }
            await resume.Task.WaitAsync(token);
            await Task.Yield();
            Interlocked.Decrement(ref active);
            return true;
        }, CancellationToken.None);
        await saturated.Task.WaitAsync(TimeSpan.FromSeconds(10));
        Assert.Equal(3, Volatile.Read(ref active));
        Assert.False(cycle.IsCompleted);
        resume.SetResult();
        Assert.Equal(users, await cycle);
    }

    [Fact]
    public async Task RecurringJobsHostedService_RegistersSessionRetentionCleanup() {
        var manager = new RecordingRecurringJobManager();
        var verifier = new RecordingRecurringJobRegistrationVerifier();
        using var health = new JobManagerHealth(TimeProvider.System);
        await CreateRecurringJobsHostedService(manager, verifier, health).StartAsync(CancellationToken.None);
        Assert.True(manager.JobIds.Contains("user-sessions-cleanup", StringComparer.Ordinal),
            "Expired and revoked session retention cleanup must be scheduled.");
    }

    [Fact]
    public async Task RecurringJobsHostedService_StartAsync_RegistersExpectedJobs_AndVerifiesThem() {
        var recurringJobManager = new RecordingRecurringJobManager();
        var verifier = new RecordingRecurringJobRegistrationVerifier();
        using var health = new JobManagerHealth(TimeProvider.System);
        RecurringJobsHostedService service = CreateRecurringJobsHostedService(recurringJobManager, verifier, health);

        await service.StartAsync(CancellationToken.None);

        var metrics = new JobHealthReadings(health);
        Assert.Multiple(
            () => Assert.Equal(1, metrics.Ready),
            () => Assert.Equal(RecurringJobIds.All.Length, metrics.Intervals.Count),
            () => Assert.Equal(0, metrics.Intervals["billing.renewal"]),
            () => Assert.Equal(60, metrics.Intervals["billing.cancellation-telegram"]),
            () => Assert.Equal(900, metrics.Intervals["atomic-command-receipts.cleanup"]),
            () => Assert.Equal(900, metrics.Intervals["users.pending_body_goals"]),
            () => Assert.Equal(3600, metrics.Intervals["weekly_goals.reminders"]),
            () => Assert.Equal(60, metrics.Intervals["notifications.personal_reminders"]),
            () => Assert.Equal(86400, metrics.Intervals["admin.mcp_drafts_cleanup"]));
        Assert.Equal(("45 3 * * *", TimeZoneInfo.Utc), recurringJobManager.Schedules[RecurringJobIds.AdminMcpDraftsCleanup]);
        Assert.Equal(("*/5 * * * *", TimeZoneInfo.Utc), recurringJobManager.Schedules[RecurringJobIds.WeeklyAnalysisScheduler]);
        Assert.Equal(("* * * * *", TimeZoneInfo.Utc), recurringJobManager.Schedules[RecurringJobIds.WeeklyAnalysisProcessing]);
        Assert.Equal(("*/5 * * * *", TimeZoneInfo.Utc), recurringJobManager.Schedules[RecurringJobIds.WeeklyAnalysisNotification]);
        Assert.Equal(
            [
                RecurringJobIds.ImageAssetsCleanup,
                RecurringJobIds.BillingRenewal,
                RecurringJobIds.BillingCancellationEmail,
                RecurringJobIds.BillingCancellationTelegram,
                RecurringJobIds.BillingWebhookInbox,
                RecurringJobIds.PaddleNotificationRecovery,
                RecurringJobIds.FastingNotifications,
                RecurringJobIds.ImageObjectDeletionOutbox,
                RecurringJobIds.EmailOutbox,
                RecurringJobIds.NotificationWebPushOutbox,
                RecurringJobIds.AchievementEvaluationOutbox,
                RecurringJobIds.AtomicCommandReceiptsCleanup,
                RecurringJobIds.AdminMcpDraftsCleanup,
                RecurringJobIds.NotificationsCleanup,
                RecurringJobIds.UsersCleanup,
                RecurringJobIds.PendingBodyGoals,
                RecurringJobIds.UserLoginEventsCleanup,
                "user-sessions-cleanup",
                RecurringJobIds.MarketingAttributionCleanup,
                RecurringJobIds.FastingTelemetryCleanup,
                RecurringJobIds.ClientTaskReminders,
                RecurringJobIds.WeeklyGoalReminders,
                RecurringJobIds.PersonalReminders,
                RecurringJobIds.WeeklyAnalysisScheduler,
                RecurringJobIds.WeeklyAnalysisProcessing,
                RecurringJobIds.WeeklyAnalysisNotification,
            ],
            recurringJobManager.JobIds);
        Assert.Equal(
            [
                RecurringJobIds.ImageAssetsCleanup,
                RecurringJobIds.NotificationsCleanup,
                RecurringJobIds.AtomicCommandReceiptsCleanup,
                RecurringJobIds.AdminMcpDraftsCleanup,
                RecurringJobIds.UsersCleanup,
                RecurringJobIds.PendingBodyGoals,
                RecurringJobIds.BillingRenewal,
                RecurringJobIds.BillingWebhookInbox,
                RecurringJobIds.BillingCancellationEmail,
                RecurringJobIds.BillingCancellationTelegram,
                RecurringJobIds.PaddleNotificationRecovery,
                RecurringJobIds.FastingNotifications,
                RecurringJobIds.ImageObjectDeletionOutbox,
                RecurringJobIds.EmailOutbox,
                RecurringJobIds.NotificationWebPushOutbox,
                RecurringJobIds.AchievementEvaluationOutbox,
                RecurringJobIds.UserLoginEventsCleanup,
                "user-sessions-cleanup",
                RecurringJobIds.MarketingAttributionCleanup,
                RecurringJobIds.FastingTelemetryCleanup,
                RecurringJobIds.ClientTaskReminders,
                RecurringJobIds.WeeklyGoalReminders,
                RecurringJobIds.PersonalReminders,
                RecurringJobIds.WeeklyAnalysisScheduler,
                RecurringJobIds.WeeklyAnalysisProcessing,
                RecurringJobIds.WeeklyAnalysisNotification,
            ],
            verifier.ExpectedJobIds);
    }

    [Fact]
    public async Task RecurringJobsHostedService_StartAsync_WhenRegistrationLockTimesOut_RetriesWithoutRestarting() {
        var recurringJobManager = new RecordingRecurringJobManager(RecurringJobIds.ImageObjectDeletionOutbox);
        var verifier = new RecordingRecurringJobRegistrationVerifier();
        using var health = new JobManagerHealth(TimeProvider.System);
        RecurringJobsHostedService service = CreateRecurringJobsHostedService(recurringJobManager, verifier, health);

        await service.StartAsync(CancellationToken.None);

        Assert.Equal(2, recurringJobManager.RegistrationAttempts[RecurringJobIds.ImageObjectDeletionOutbox]);
        Assert.Empty(RecurringJobIds.All.Except(recurringJobManager.JobIds, StringComparer.Ordinal));
        Assert.Equal(RecurringJobIds.All, verifier.ExpectedJobIds, StringComparer.Ordinal);
    }

    [Fact]
    public async Task RecurringJobsHostedService_StartAsync_WhenVerificationFails_Throws() {
        var recurringJobManager = new RecordingRecurringJobManager();
        var verifier = new ThrowingRecurringJobRegistrationVerifier();
        using var health = new JobManagerHealth(TimeProvider.System);
        RecurringJobsHostedService service = CreateRecurringJobsHostedService(recurringJobManager, verifier, health);

        await Assert.ThrowsAsync<InvalidOperationException>(() => service.StartAsync(CancellationToken.None));
        Assert.Equal(0, new JobHealthReadings(health).Ready);
    }

    [Fact]
    public async Task RecurringJobsHostedService_StopAsync_CompletesWithoutWork() {
        var recurringJobManager = new RecordingRecurringJobManager();
        var verifier = new RecordingRecurringJobRegistrationVerifier();
        using var health = new JobManagerHealth(TimeProvider.System);
        RecurringJobsHostedService service = CreateRecurringJobsHostedService(recurringJobManager, verifier, health);

        await service.StopAsync(CancellationToken.None);

        Assert.Empty(recurringJobManager.RegistrationAttempts);
        Assert.Empty(verifier.ExpectedJobIds);
        var metrics = new JobHealthReadings(health);
        Assert.Equal(0, metrics.Ready);
        Assert.Empty(metrics.Intervals);
    }

    [ExcludeFromCodeCoverage]
    private static RecurringJobsHostedService CreateRecurringJobsHostedService(
        IRecurringJobManager recurringJobManager,
        IRecurringJobRegistrationVerifier verifier,
        JobManagerHealth health) =>
        new(
            recurringJobManager,
            verifier,
            Options.Create(new ImageCleanupOptions { Cron = "0 * * * *" }),
            Options.Create(new BillingRenewalOptions { Enabled = false, Cron = "15 * * * *" }),
            Options.Create(new FastingNotificationOptions { Cron = "* * * * *" }),
            Options.Create(new ImageObjectDeletionOutboxOptions { Cron = "* * * * *" }),
            Options.Create(new EmailOutboxOptions { Cron = "* * * * *" }),
            Options.Create(new NotificationWebPushOutboxOptions { Cron = "* * * * *" }),
            Options.Create(new NotificationCleanupOptions {
                TransientTypes = ["Test"],
                Cron = "15 4 * * *",
            }),
            Options.Create(new UserLoginEventCleanupOptions { Cron = "0 3 * * *" }),
            Options.Create(new MarketingAttributionCleanupOptions { Cron = "30 3 * * *" }),
            Options.Create(new UserCleanupOptions { Cron = "30 2 * * *" }),
            Options.Create(new ClientTaskReminderOptions { Cron = "0 * * * *" }),
            Options.Create(new WeeklyGoalReminderOptions { Cron = "0 * * * *" }),
            NullLogger<RecurringJobsHostedService>.Instance,
            health);

    [ExcludeFromCodeCoverage]
    private sealed class RecordingRecurringJobManager(string? transientLockJobId = null) : IRecurringJobManager {
        private bool _shouldTimeout = transientLockJobId is not null;

        public List<string> JobIds { get; } = [];
        public Dictionary<string, int> RegistrationAttempts { get; } = [with(StringComparer.Ordinal)];
        public Dictionary<string, (string Cron, TimeZoneInfo TimeZone)> Schedules { get; } = [with(StringComparer.Ordinal)];

        public void AddOrUpdate(string recurringJobId, Job job, string cronExpression, RecurringJobOptions options) {
            RegistrationAttempts[recurringJobId] = RegistrationAttempts.GetValueOrDefault(recurringJobId) + 1;

            if (_shouldTimeout && string.Equals(recurringJobId, transientLockJobId, StringComparison.Ordinal)) {
                _shouldTimeout = false;
                throw new DistributedLockTimeoutException(recurringJobId);
            }

            JobIds.Add(recurringJobId);
            Schedules[recurringJobId] = (cronExpression, options.TimeZone);
        }

        public void Trigger(string recurringJobId) => throw new NotSupportedException();

        public void RemoveIfExists(string recurringJobId) => throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingRecurringJobRegistrationVerifier : IRecurringJobRegistrationVerifier {
        public List<string> ExpectedJobIds { get; } = [];

        public void EnsureRegistered(IReadOnlyCollection<string> expectedJobIds) {
            ExpectedJobIds.AddRange(expectedJobIds);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingRecurringJobRegistrationVerifier : IRecurringJobRegistrationVerifier {
        public void EnsureRegistered(IReadOnlyCollection<string> expectedJobIds) {
            throw new InvalidOperationException("verification failed");
        }
    }
}
