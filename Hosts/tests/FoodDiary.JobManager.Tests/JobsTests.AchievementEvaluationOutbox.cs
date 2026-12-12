using FoodDiary.JobManager.Services;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Tests;

public sealed partial class JobsTests {
    [Fact]
    public async Task AchievementEvaluationOutboxJob_WhenEnabled_ProcessesDueMessages() {
        var processor = new RecordingAchievementEvaluationOutboxProcessor(processed: 3);
        var tracker = new JobExecutionStateTracker();
        var job = new AchievementEvaluationOutboxJob(
            processor,
            Options.Create(new AchievementEvaluationOutboxOptions { Enabled = true, BatchSize = 7 }),
            new JobExecutionObserver(TimeProvider.System, tracker),
            NullLogger<AchievementEvaluationOutboxJob>.Instance);

        await job.Execute(CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(7, processor.BatchSize),
            () => Assert.Equal(0, tracker.GetSnapshot("achievements.evaluation_outbox")?.ConsecutiveFailures));
    }

    [Fact]
    public async Task AchievementEvaluationOutboxJob_WhenDisabled_DoesNotProcess() {
        var processor = new RecordingAchievementEvaluationOutboxProcessor(processed: 3);
        var tracker = new JobExecutionStateTracker();
        var job = new AchievementEvaluationOutboxJob(
            processor,
            Options.Create(new AchievementEvaluationOutboxOptions { Enabled = false }),
            new JobExecutionObserver(TimeProvider.System, tracker),
            NullLogger<AchievementEvaluationOutboxJob>.Instance);

        await job.Execute(CancellationToken.None);

        Assert.Null(processor.BatchSize);
        Assert.Equal(0, tracker.GetSnapshot("achievements.evaluation_outbox")?.ConsecutiveFailures);
        Assert.Null(tracker.GetSnapshot("achievements.evaluation_outbox")?.LastSucceededAtUtc);
    }

    [Fact]
    public async Task AchievementEvaluationOutboxJob_WhenCanceled_RecordsCancellationAndRethrows() {
        var processor = new RecordingAchievementEvaluationOutboxProcessor(processed: 0);
        var tracker = new JobExecutionStateTracker();
        var job = new AchievementEvaluationOutboxJob(
            processor,
            Options.Create(new AchievementEvaluationOutboxOptions { Enabled = true }),
            new JobExecutionObserver(TimeProvider.System, tracker),
            NullLogger<AchievementEvaluationOutboxJob>.Instance);
        using var cancellation = new CancellationTokenSource();
        await cancellation.CancelAsync();

        await Assert.ThrowsAsync<OperationCanceledException>(() => job.Execute(cancellation.Token));

        Assert.Equal(0, tracker.GetSnapshot("achievements.evaluation_outbox")?.ConsecutiveFailures);
    }

    [Fact]
    public async Task AchievementEvaluationOutboxJob_WhenProcessorFails_RecordsFailureAndRethrows() {
        IAchievementEvaluationOutboxProcessor processor = new ThrowingAchievementEvaluationOutboxProcessor();
        var tracker = new JobExecutionStateTracker();
        var job = new AchievementEvaluationOutboxJob(
            processor,
            Options.Create(new AchievementEvaluationOutboxOptions { Enabled = true }),
            new JobExecutionObserver(TimeProvider.System, tracker),
            NullLogger<AchievementEvaluationOutboxJob>.Instance);

        await Assert.ThrowsAsync<InvalidOperationException>(() => job.Execute(CancellationToken.None));

        Assert.Equal(1, tracker.GetSnapshot("achievements.evaluation_outbox")?.ConsecutiveFailures);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingAchievementEvaluationOutboxProcessor(int processed) : IAchievementEvaluationOutboxProcessor {
        public int? BatchSize { get; private set; }

        public Task<int> ProcessDueAsync(int batchSize, CancellationToken cancellationToken = default) {
            BatchSize = batchSize;
            return Task.FromResult(processed);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingAchievementEvaluationOutboxProcessor : IAchievementEvaluationOutboxProcessor {
        public Task<int> ProcessDueAsync(int batchSize, CancellationToken cancellationToken = default) =>
            throw new InvalidOperationException("failure");
    }
}
