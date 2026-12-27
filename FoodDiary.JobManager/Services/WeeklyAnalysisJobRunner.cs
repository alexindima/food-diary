using System.Diagnostics;

namespace FoodDiary.JobManager.Services;

public sealed class WeeklyAnalysisJobRunner(JobExecutionObserver observer, ILogger<WeeklyAnalysisJobRunner> logger) {
    public async Task RunAsync(string name, bool enabled, Func<CancellationToken, Task<int>> run, CancellationToken cancellationToken) {
        Stopwatch stopwatch = observer.Start(name);
        try {
            if (!enabled) {
                JobExecutionObserver.RecordDisabled(name);
                return;
            }
            int processed = await run(cancellationToken);
            observer.RecordSuccess(name, processed: processed);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            observer.RecordCanceled(name);
            throw;
        } catch (Exception error) {
            logger.LogError("Weekly job {Job} failed with {ErrorType}", name, error.GetType().Name);
            observer.RecordFailure(name);
            throw;
        } finally {
            JobExecutionObserver.RecordDuration(name, stopwatch);
        }
    }
}
