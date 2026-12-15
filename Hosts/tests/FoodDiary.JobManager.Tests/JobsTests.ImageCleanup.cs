using System.Diagnostics.Metrics;
using FoodDiary.JobManager.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Service.Contracts.Commands.CleanupOrphanImages;
using FoodDiary.Modules.Images.Service.Contracts.Common;
using FoodDiary.Testing;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Tests;

public sealed partial class JobsTests {
    [Fact]
    public async Task ImageCleanupJob_RecordsSuccessMetrics() {
        long? executionCount = null;
        string? outcome = null;
        long? deletedItems = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "images.cleanup",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: (value, _) => deletedItems = value,
            onDuration: (value, _) => duration = value);

        var cleanupService = new RecordingImageCleanupService([2, 0]);
        IOptions<ImageCleanupOptions> options = Options.Create(new ImageCleanupOptions { BatchSize = 2, OlderThanHours = 12 });
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new ImageCleanupJob(
            RequestTestSender.Create(cleanupService),
            options,
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<ImageCleanupJob>.Instance);

        await job.Execute();

        Assert.Equal(1, executionCount);
        Assert.Equal("success", outcome);
        Assert.Equal(2, deletedItems);
        Assert.NotNull(duration);
        Assert.True(duration >= 0);
        Assert.Equal(0, tracker.GetSnapshot("images.cleanup")?.ConsecutiveFailures);
        Assert.Equal(now, tracker.GetSnapshot("images.cleanup")?.LastSucceededAtUtc);
    }

    [Fact]
    public async Task ImageCleanupJob_WhenCanceledBeforeWork_RecordsCanceledMetricAndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "images.cleanup",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onDuration: (value, _) => duration = value);

        var cleanupService = new RecordingImageCleanupService([1]);
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new ImageCleanupJob(
            RequestTestSender.Create(cleanupService),
            Options.Create(new ImageCleanupOptions { BatchSize = 1, OlderThanHours = 12 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<ImageCleanupJob>.Instance);
        using var cts = new CancellationTokenSource();
        await cts.CancelAsync();

        await Assert.ThrowsAsync<OperationCanceledException>(() => job.Execute(cts.Token));

        Assert.Equal(1, executionCount);
        Assert.Equal("canceled", outcome);
        Assert.NotNull(duration);
        Assert.Empty(cleanupService.BatchSizes);
        JobExecutionStateSnapshot? snapshot = tracker.GetSnapshot("images.cleanup");
        Assert.NotNull(snapshot);
        Assert.Equal(now, snapshot.Value.LastStartedAtUtc);
        Assert.Null(snapshot.Value.LastSucceededAtUtc);
        Assert.Null(snapshot.Value.LastFailedAtUtc);
        Assert.Equal(0, snapshot.Value.ConsecutiveFailures);
    }

    [Fact]
    public async Task ImageCleanupJob_WithNonPositiveBatchSize_UsesOne() {
        var cleanupService = new RecordingImageCleanupService([1, 0]);
        IOptions<ImageCleanupOptions> options = Options.Create(new ImageCleanupOptions { BatchSize = 0, OlderThanHours = 12 });
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var job = new ImageCleanupJob(
            RequestTestSender.Create(cleanupService),
            options,
            new JobExecutionObserver(new FixedDateTimeProvider(now), new JobExecutionStateTracker()),
            NullLogger<ImageCleanupJob>.Instance);

        await job.Execute();

        Assert.Equal([1], cleanupService.BatchSizes);
        Assert.Equal(now.AddHours(-12), cleanupService.OlderThanValues[0]);
    }

    [Fact]
    public async Task ImageCleanupJob_WithNonPositiveOlderThan_UsesDefault12Hours() {
        var cleanupService = new RecordingImageCleanupService([0]);
        IOptions<ImageCleanupOptions> options = Options.Create(new ImageCleanupOptions { BatchSize = 10, OlderThanHours = 0 });
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var job = new ImageCleanupJob(
            RequestTestSender.Create(cleanupService),
            options,
            new JobExecutionObserver(new FixedDateTimeProvider(now), new JobExecutionStateTracker()),
            NullLogger<ImageCleanupJob>.Instance);

        await job.Execute();

        Assert.Single(cleanupService.OlderThanValues);
        Assert.Equal(now.AddHours(-12), cleanupService.OlderThanValues[0]);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingImageCleanupService(IEnumerable<int> results) : IRequestHandler<CleanupOrphanImagesCommand, ImageCleanupResult> {
        private readonly Queue<int> _results = new(results);

        public List<int> BatchSizes { get; } = [];
        public List<DateTime> OlderThanValues { get; } = [];

        public Task<DeleteImageAssetResult> DeleteIfUnusedAsync(ImageAssetId assetId, CancellationToken cancellationToken = default) =>
            Task.FromResult<DeleteImageAssetResult>(new DeleteImageAssetResult.Refused());

        public Task<ImageCleanupResult> Handle(CleanupOrphanImagesCommand request, CancellationToken cancellationToken) {
            DateTime olderThanUtc = request.OlderThanUtc;
            int batchSize = request.BatchSize;
            OlderThanValues.Add(olderThanUtc);
            BatchSizes.Add(batchSize);
            int value = _results.Count > 0 ? _results.Dequeue() : 0;
            return Task.FromResult(new ImageCleanupResult(value, 0, 0));
        }
    }
}
