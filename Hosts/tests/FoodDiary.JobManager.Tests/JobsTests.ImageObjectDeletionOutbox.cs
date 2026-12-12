using System.Diagnostics.Metrics;
using FoodDiary.JobManager.Services;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Tests;

public sealed partial class JobsTests {
    [Fact]
    public async Task ImageObjectDeletionOutboxJob_WhenEnabled_ProcessesDueMessagesAndRecordsSuccess() {
        long? executionCount = null;
        string? outcome = null;
        long? processedItems = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "images.object_deletion_outbox",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onProcessedItems: (value, _) => processedItems = value,
            onDuration: (value, _) => duration = value);

        var processor = new RecordingImageObjectDeletionOutboxProcessor(processed: 3);
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new ImageObjectDeletionOutboxJob(
            processor,
            Options.Create(new ImageObjectDeletionOutboxOptions { Enabled = true, BatchSize = 7 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<ImageObjectDeletionOutboxJob>.Instance);

        await job.Execute(CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(7, processor.BatchSize),
            () => Assert.Equal(1, executionCount),
            () => Assert.Equal("success", outcome),
            () => Assert.Equal(3, processedItems),
            () => Assert.NotNull(duration),
            () => Assert.Equal(0, tracker.GetSnapshot("images.object_deletion_outbox")?.ConsecutiveFailures),
            () => Assert.Equal(now, tracker.GetSnapshot("images.object_deletion_outbox")?.LastSucceededAtUtc));
    }

    [Fact]
    public async Task ImageObjectDeletionOutboxJob_WhenDisabled_RecordsDisabledWithoutProcessing() {
        var processor = new RecordingImageObjectDeletionOutboxProcessor(processed: 3);
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new ImageObjectDeletionOutboxJob(
            processor,
            Options.Create(new ImageObjectDeletionOutboxOptions { Enabled = false, BatchSize = 7 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<ImageObjectDeletionOutboxJob>.Instance);

        await AssertDisabledOutboxMetricsAsync("images.object_deletion_outbox", job.Execute);

        Assert.Multiple(
            () => Assert.Null(processor.BatchSize),
            () => Assert.Equal(0, tracker.GetSnapshot("images.object_deletion_outbox")?.ConsecutiveFailures),
            () => Assert.Null(tracker.GetSnapshot("images.object_deletion_outbox")?.LastSucceededAtUtc));
    }

    [Fact]
    public async Task ImageObjectDeletionOutboxJob_WhenCanceledBeforeWork_RecordsCanceledMetricAndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "images.object_deletion_outbox",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onProcessedItems: null,
            onDuration: (value, _) => duration = value);

        var processor = new RecordingImageObjectDeletionOutboxProcessor(processed: 3);
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new ImageObjectDeletionOutboxJob(
            processor,
            Options.Create(new ImageObjectDeletionOutboxOptions { Enabled = true, BatchSize = 7 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<ImageObjectDeletionOutboxJob>.Instance);
        using var cts = new CancellationTokenSource();
        await cts.CancelAsync();

        await Assert.ThrowsAsync<OperationCanceledException>(() => job.Execute(cts.Token));

        JobExecutionStateSnapshot? snapshot = tracker.GetSnapshot("images.object_deletion_outbox");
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
    public async Task ImageObjectDeletionOutboxJob_WhenProcessorFails_RecordsFailureAndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "images.object_deletion_outbox",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onProcessedItems: null,
            onDuration: (value, _) => duration = value);

        var processor = new ThrowingImageObjectDeletionOutboxProcessor();
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new ImageObjectDeletionOutboxJob(
            processor,
            Options.Create(new ImageObjectDeletionOutboxOptions { Enabled = true, BatchSize = 7 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<ImageObjectDeletionOutboxJob>.Instance);

        await Assert.ThrowsAsync<InvalidOperationException>(() => job.Execute(CancellationToken.None));

        Assert.Multiple(
            () => Assert.Equal(1, executionCount),
            () => Assert.Equal("failure", outcome),
            () => Assert.NotNull(duration),
            () => Assert.Equal(1, tracker.GetSnapshot("images.object_deletion_outbox")?.ConsecutiveFailures),
            () => Assert.Equal(now, tracker.GetSnapshot("images.object_deletion_outbox")?.LastFailedAtUtc));
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingImageObjectDeletionOutboxProcessor(int processed) : IImageObjectDeletionOutboxProcessor {
        public Task<int> ProcessKeysAsync(IReadOnlyList<string> objectKeys, CancellationToken cancellationToken) => throw new NotSupportedException();
        public int? BatchSize { get; private set; }

        public Task<int> ProcessDueAsync(int batchSize, CancellationToken cancellationToken = default) {
            BatchSize = batchSize;
            return Task.FromResult(processed);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingImageObjectDeletionOutboxProcessor : IImageObjectDeletionOutboxProcessor {
        public Task<int> ProcessKeysAsync(IReadOnlyList<string> objectKeys, CancellationToken cancellationToken) => throw new NotSupportedException();
        public Task<int> ProcessDueAsync(int batchSize, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("Image object deletion outbox processor failed.");
    }
}
