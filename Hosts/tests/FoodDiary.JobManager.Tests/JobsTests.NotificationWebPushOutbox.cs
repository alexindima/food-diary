using System.Diagnostics.Metrics;
using FoodDiary.JobManager.Services;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Tests;

public sealed partial class JobsTests {
    [Fact]
    public async Task NotificationWebPushOutboxJob_WhenEnabled_ProcessesDueMessagesAndRecordsSuccess() {
        long? executionCount = null;
        string? outcome = null;
        long? processedItems = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "notifications.web_push_outbox",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onProcessedItems: (value, _) => processedItems = value,
            onDuration: (value, _) => duration = value);

        var processor = new RecordingNotificationWebPushOutboxProcessor(processed: 4);
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new NotificationWebPushOutboxJob(
            processor,
            Options.Create(new NotificationWebPushOutboxOptions { Enabled = true, BatchSize = 9 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<NotificationWebPushOutboxJob>.Instance);

        await job.Execute(CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(9, processor.BatchSize),
            () => Assert.Equal(1, executionCount),
            () => Assert.Equal("success", outcome),
            () => Assert.Equal(4, processedItems),
            () => Assert.NotNull(duration),
            () => Assert.Equal(0, tracker.GetSnapshot("notifications.web_push_outbox")?.ConsecutiveFailures),
            () => Assert.Equal(now, tracker.GetSnapshot("notifications.web_push_outbox")?.LastSucceededAtUtc));
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, true)]
    public async Task NotificationWebPushOutboxJob_WhenDisabled_RecordsDisabledWithoutProcessing(bool jobEnabled, bool transportPaused) {
        var processor = new RecordingNotificationWebPushOutboxProcessor(processed: 4) { IsDeliveryPaused = transportPaused };
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new NotificationWebPushOutboxJob(
            processor,
            Options.Create(new NotificationWebPushOutboxOptions { Enabled = jobEnabled, BatchSize = 9 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<NotificationWebPushOutboxJob>.Instance);

        await AssertDisabledOutboxMetricsAsync("notifications.web_push_outbox", job.Execute);

        Assert.Multiple(
            () => Assert.Null(processor.BatchSize),
            () => Assert.Equal(0, tracker.GetSnapshot("notifications.web_push_outbox")?.ConsecutiveFailures),
            () => Assert.Null(tracker.GetSnapshot("notifications.web_push_outbox")?.LastSucceededAtUtc));
    }

    [Fact]
    public async Task NotificationWebPushOutboxJob_WhenCanceledBeforeWork_RecordsCanceledMetricAndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "notifications.web_push_outbox",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onProcessedItems: null,
            onDuration: (value, _) => duration = value);

        var processor = new RecordingNotificationWebPushOutboxProcessor(processed: 4);
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new NotificationWebPushOutboxJob(
            processor,
            Options.Create(new NotificationWebPushOutboxOptions { Enabled = true, BatchSize = 9 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<NotificationWebPushOutboxJob>.Instance);
        using var cts = new CancellationTokenSource();
        await cts.CancelAsync();

        await Assert.ThrowsAsync<OperationCanceledException>(() => job.Execute(cts.Token));

        JobExecutionStateSnapshot? snapshot = tracker.GetSnapshot("notifications.web_push_outbox");
        Assert.NotNull(snapshot);
        Assert.Multiple(
            () => Assert.Null(processor.BatchSize),
            () => Assert.Equal(1, executionCount),
            () => Assert.Equal("canceled", outcome),
            () => Assert.NotNull(duration),
            () => Assert.Equal(now, snapshot.Value.LastStartedAtUtc),
            () => Assert.Null(snapshot.Value.LastSucceededAtUtc),
            () => Assert.Null(snapshot.Value.LastFailedAtUtc),
            () => Assert.Equal(0, snapshot.Value.ConsecutiveFailures));
    }

    [Fact]
    public async Task NotificationWebPushOutboxJob_WhenProcessorFails_RecordsFailureAndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "notifications.web_push_outbox",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onProcessedItems: null,
            onDuration: (value, _) => duration = value);

        var processor = new ThrowingNotificationWebPushOutboxProcessor();
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new NotificationWebPushOutboxJob(
            processor,
            Options.Create(new NotificationWebPushOutboxOptions { Enabled = true, BatchSize = 9 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<NotificationWebPushOutboxJob>.Instance);

        await Assert.ThrowsAsync<InvalidOperationException>(() => job.Execute(CancellationToken.None));

        Assert.Multiple(
            () => Assert.Equal(1, executionCount),
            () => Assert.Equal("failure", outcome),
            () => Assert.NotNull(duration),
            () => Assert.Equal(1, tracker.GetSnapshot("notifications.web_push_outbox")?.ConsecutiveFailures),
            () => Assert.Equal(now, tracker.GetSnapshot("notifications.web_push_outbox")?.LastFailedAtUtc));
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingNotificationWebPushOutboxProcessor(int processed) : INotificationWebPushOutboxProcessor {
        public bool IsDeliveryPaused { get; init; }
        public int? BatchSize { get; private set; }

        public Task<int> ProcessDueAsync(int batchSize, CancellationToken cancellationToken = default) {
            BatchSize = batchSize;
            return Task.FromResult(processed);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingNotificationWebPushOutboxProcessor : INotificationWebPushOutboxProcessor {
        public Task<int> ProcessDueAsync(int batchSize, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("Notification web-push outbox processor failed.");
    }
}
