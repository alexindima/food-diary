using System.Diagnostics;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using Hangfire;

namespace FoodDiary.JobManager.Services;

public sealed class WeeklyNutritionAnalysisProcessingJob(WeeklyAnalysisOptions options, WeeklyAnalysisProcessor recovery,
    IServiceScopeFactory scopes, WeeklyAnalysisJobRunner runner, ILogger<WeeklyNutritionAnalysisProcessingJob> logger) {
    internal const string JobName = "weekly_analysis.processing";

    [AutomaticRetry(Attempts = 0)]
    public Task Execute(CancellationToken cancellationToken = default) =>
        runner.RunAsync(JobName, options.ProcessingEnabled, ProcessAsync, cancellationToken);

    private async Task<int> ProcessAsync(CancellationToken cancellationToken) {
        await recovery.RecoverAsync(cancellationToken);
        return await DrainAsync(async token => {
            await using AsyncServiceScope scope = scopes.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisProcessor>().ProcessOneAsync(LogAttempt, token);
        }, cancellationToken);
    }

    private void LogAttempt(AnalysisAttemptLog attempt) =>
        logger.LogInformation("Weekly AI {OperationId} attempt={Attempt} state={State} code={Code} model={Model} retryMs={RetryMs}",
            attempt.OperationId, attempt.Attempt, attempt.State, attempt.Code, attempt.Model, attempt.RetryMs);

    internal static async Task<int> DrainAsync(Func<CancellationToken, Task<bool>> process, CancellationToken cancellationToken) {
        var timer = Stopwatch.StartNew();
        // A failure in one lane must not cancel the other two in-flight provider calls.
        int[] completed = await Task.WhenAll(DrainLaneAsync(), DrainLaneAsync(), DrainLaneAsync());
        return completed.Sum();

        async Task<int> DrainLaneAsync() {
            int processed = 0;
            while (timer.Elapsed < TimeSpan.FromSeconds(55) && !cancellationToken.IsCancellationRequested &&
                await process(cancellationToken)) {
                processed++;
            }
            cancellationToken.ThrowIfCancellationRequested();
            return processed;
        }
    }
}
