using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using Hangfire;

namespace FoodDiary.JobManager.Services;

public sealed class WeeklyNutritionAnalysisSchedulerJob(
    WeeklyAnalysisOptions options, WeeklyAnalysisScheduler scheduler, WeeklyAnalysisJobRunner runner) {
    internal const string JobName = "weekly_analysis.scheduler";

    [AutomaticRetry(Attempts = 0)]
    [DisableConcurrentExecution(60)]
    public Task Execute(CancellationToken cancellationToken = default) =>
        runner.RunAsync(JobName, options.SchedulerEnabled, async token => {
            await scheduler.RunAsync(token);
            return 0;
        }, cancellationToken);
}
