using System.Diagnostics;
using FoodDiary.Mediator;
using FoodDiary.Modules.Identity.Contracts.Authentication.Commands.CleanupSessions;
using Hangfire;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Services;

public sealed class UserSessionCleanupJob(ISender sender, IOptions<UserSessionCleanupOptions> options, JobExecutionObserver observer) {
    internal const string JobName = "users.sessions_cleanup";

    [AutomaticRetry(Attempts = RecurringJobExecutionPolicy.CleanupRetryAttempts, OnAttemptsExceeded = AttemptsExceededAction.Fail)]
    [DisableConcurrentExecution(RecurringJobExecutionPolicy.CleanupConcurrencyTimeoutSeconds)]
    public async Task Execute(CancellationToken cancellationToken = default) {
        Stopwatch stopwatch = observer.Start(JobName);
        try {
            cancellationToken.ThrowIfCancellationRequested();
            UserSessionCleanupOptions settings = options.Value;
            if (!settings.Enabled) {
                JobExecutionObserver.RecordDisabled(JobName);
                return;
            }
            int deleted = await sender.Send(
                new CleanupSessionsCommand(observer.UtcNow.AddDays(-settings.RetentionDays), settings.BatchSize, settings.MaxBatches),
                cancellationToken);
            observer.RecordSuccess(JobName, deleted: deleted);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            observer.RecordCanceled(JobName);
            throw;
        } catch {
            observer.RecordFailure(JobName);
            throw;
        } finally {
            JobExecutionObserver.RecordDuration(JobName, stopwatch);
        }
    }
}
