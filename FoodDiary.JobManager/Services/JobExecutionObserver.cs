using System.Diagnostics.CodeAnalysis;
using System.Diagnostics;

namespace FoodDiary.JobManager.Services;

public sealed class JobExecutionObserver(
    TimeProvider timeProvider,
    IJobExecutionStateTracker executionStateTracker) {
    public DateTime UtcNow => timeProvider.GetUtcNow().UtcDateTime;

    public Stopwatch Start(string jobName) {
        executionStateTracker.RecordStarted(jobName, UtcNow);
        return Stopwatch.StartNew();
    }

    public static void RecordDisabled(string jobName) => RecordExecution(jobName, "disabled");

    // Invoke outside the dispatch catch so Hangfire sees an outage without counting it twice.
    public void RecordCleanupOutcome(string jobName, int deleted, int skipped, int failed) {
        int completed = checked(deleted + skipped);
        if (failed == 0) {
            RecordSuccess(jobName, processed: completed, deleted: deleted);
            return;
        }

        RecordBatchFailure(jobName, completed, failed, deleted);
        if (completed == 0) {
            throw new InvalidOperationException(FormattableString.Invariant($"All {failed} cleanup attempts failed for {jobName}."));
        }
    }

    // Each job decides whether its failed items are retried individually or as a batch.
    public void RecordBatchFailure(string jobName, int completed, int failed, int? deleted = null) {
        RecordExecution(jobName, completed > 0 ? "partial" : "failure");
        var tag = new KeyValuePair<string, object?>("fooddiary.job.name", jobName);
        JobManagerTelemetry.JobProcessedItemsCounter.Add(completed, tag);
        JobManagerTelemetry.JobFailedItemsCounter.Add(failed, tag);
        if (deleted is { } count) {
            JobManagerTelemetry.JobDeletedItemsCounter.Add(count, tag);
        }
        executionStateTracker.RecordFailure(jobName, UtcNow);
    }

    public void RecordSuccess(string jobName, int? processed = null, int? deleted = null) {
        RecordExecution(jobName, "success");

        if (processed.HasValue) {
            JobManagerTelemetry.JobProcessedItemsCounter.Add(
                processed.Value,
                new KeyValuePair<string, object?>("fooddiary.job.name", jobName));
        }

        if (deleted.HasValue) {
            JobManagerTelemetry.JobDeletedItemsCounter.Add(
                deleted.Value,
                new KeyValuePair<string, object?>("fooddiary.job.name", jobName));
        }

        executionStateTracker.RecordSuccess(jobName, UtcNow);
    }

    [SuppressMessage(
        "ReSharper",
        "MemberCanBeMadeStatic.Global",
        Justification = "Cancellation recording is part of the injected job execution observer API.")]
    public void RecordCanceled(string jobName) {
        RecordExecution(jobName, "canceled");
    }

    public void RecordFailure(string jobName) {
        RecordExecution(jobName, "failure");
        executionStateTracker.RecordFailure(jobName, UtcNow);
    }

    public static void RecordDuration(string jobName, Stopwatch stopwatch) {
        stopwatch.Stop();
        JobManagerTelemetry.JobExecutionDuration.Record(
            stopwatch.Elapsed.TotalMilliseconds,
            new KeyValuePair<string, object?>("fooddiary.job.name", jobName));
    }

    private static void RecordExecution(string jobName, string outcome) {
        JobManagerTelemetry.JobExecutionCounter.Add(
            1,
            new KeyValuePair<string, object?>("fooddiary.job.name", jobName),
            new KeyValuePair<string, object?>("fooddiary.job.outcome", outcome));
    }
}
