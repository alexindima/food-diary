using System.Diagnostics.Metrics;
using FoodDiary.JobManager.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Commands.CleanupExpiredNotifications;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Tests;

public sealed partial class JobsTests {
    [Fact]
    public async Task NotificationCleanupJob_RecordsSuccessMetrics_AndBuildsExpectedPolicy() {
        long? executionCount = null;
        string? outcome = null;
        long? deletedItems = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "notifications.cleanup",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: (value, _) => deletedItems = value,
            onDuration: (value, _) => duration = value);

        var cleanupService = new RecordingNotificationCleanupService([2, 0]);
        IOptions<NotificationCleanupOptions> options = Options.Create(new NotificationCleanupOptions {
            TransientTypes = ["Test", "Reminder"],
            BatchSize = 2,
            TransientReadRetentionDays = 3,
            TransientUnreadRetentionDays = 5,
            StandardReadRetentionDays = 14,
            StandardUnreadRetentionDays = 30,
        });
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new NotificationCleanupJob(
            RequestTestSender.Create(cleanupService),
            options,
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<NotificationCleanupJob>.Instance);

        await job.Execute();

        Assert.Equal(1, executionCount);
        Assert.Equal("success", outcome);
        Assert.Equal(2, deletedItems);
        Assert.NotNull(duration);
        Assert.True(duration >= 0);
        Assert.Equal(0, tracker.GetSnapshot("notifications.cleanup")?.ConsecutiveFailures);
        Assert.Equal(now, tracker.GetSnapshot("notifications.cleanup")?.LastSucceededAtUtc);
        Assert.Equal(2, cleanupService.Policies.Count);
        Assert.All(cleanupService.Policies, policy => {
            Assert.Equal(["Test", "Reminder"], policy.TransientTypes);
            Assert.Equal(3, policy.TransientReadRetentionDays);
            Assert.Equal(5, policy.TransientUnreadRetentionDays);
            Assert.Equal(14, policy.StandardReadRetentionDays);
            Assert.Equal(30, policy.StandardUnreadRetentionDays);
            Assert.Equal(2, policy.BatchSize);
        });
    }

    [Fact]
    public async Task NotificationCleanupJob_WhenCleanupFails_RecordsFailureMetric_AndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "notifications.cleanup",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onDuration: (value, _) => duration = value);

        var cleanupService = new ThrowingNotificationCleanupService();
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new NotificationCleanupJob(
            RequestTestSender.Create(cleanupService),
            Options.Create(new NotificationCleanupOptions { TransientTypes = ["Test"], BatchSize = 10 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<NotificationCleanupJob>.Instance);

        await Assert.ThrowsAsync<InvalidOperationException>(() => job.Execute());

        Assert.Equal(1, executionCount);
        Assert.Equal("failure", outcome);
        Assert.NotNull(duration);
        Assert.True(duration >= 0);
        Assert.Equal(1, tracker.GetSnapshot("notifications.cleanup")?.ConsecutiveFailures);
        Assert.Equal(now, tracker.GetSnapshot("notifications.cleanup")?.LastFailedAtUtc);
    }

    [Fact]
    public async Task NotificationCleanupJob_WhenCanceledBeforeWork_RecordsCanceledMetricAndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "notifications.cleanup",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onDuration: (value, _) => duration = value);

        var cleanupService = new RecordingNotificationCleanupService([1]);
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new NotificationCleanupJob(
            RequestTestSender.Create(cleanupService),
            Options.Create(new NotificationCleanupOptions { TransientTypes = ["Test"], BatchSize = 1 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<NotificationCleanupJob>.Instance);
        using var cts = new CancellationTokenSource();
        await cts.CancelAsync();

        await Assert.ThrowsAsync<OperationCanceledException>(() => job.Execute(cts.Token));

        Assert.Equal(1, executionCount);
        Assert.Equal("canceled", outcome);
        Assert.NotNull(duration);
        Assert.Empty(cleanupService.Policies);
        JobExecutionStateSnapshot? snapshot = tracker.GetSnapshot("notifications.cleanup");
        Assert.NotNull(snapshot);
        Assert.Equal(now, snapshot.Value.LastStartedAtUtc);
        Assert.Null(snapshot.Value.LastSucceededAtUtc);
        Assert.Null(snapshot.Value.LastFailedAtUtc);
        Assert.Equal(0, snapshot.Value.ConsecutiveFailures);
    }

    [Fact]
    public async Task NoOpNotificationPusher_CompletesPushMethods() {
        var services = new ServiceCollection();
        services.AddJobManagerServices(new ConfigurationBuilder().Build());
        await using ServiceProvider provider = services.BuildServiceProvider(validateScopes: true);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        INotificationPusher pusher = scope.ServiceProvider.GetRequiredService<INotificationPusher>();
        var userId = Guid.NewGuid();

        Task count = pusher.PushUnreadCountAsync(userId, count: 5, CancellationToken.None);
        Task changed = pusher.PushNotificationsChangedAsync(userId, CancellationToken.None);

        Assert.True(count.IsCompletedSuccessfully);
        Assert.True(changed.IsCompletedSuccessfully);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingNotificationCleanupService(IEnumerable<int> results) : IRequestHandler<CleanupExpiredNotificationsCommand, int> {
        private readonly Queue<int> _results = new(results);

        public List<NotificationCleanupPolicy> Policies { get; } = [];

        public Task<int> Handle(CleanupExpiredNotificationsCommand request, CancellationToken cancellationToken) {
            Policies.Add(request.Policy);
            int value = _results.Count > 0 ? _results.Dequeue() : 0;
            return Task.FromResult(value);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingNotificationCleanupService : IRequestHandler<CleanupExpiredNotificationsCommand, int> {
        public Task<int> Handle(CleanupExpiredNotificationsCommand request, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("notification cleanup failed");
    }
}
