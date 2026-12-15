using System.Diagnostics;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Commands.ActivatePendingBodyGoals;
using FoodDiary.Modules.Users.Contracts.Common;
using Hangfire;

namespace FoodDiary.JobManager.Services;

public sealed class PendingBodyGoalsJob(
    IPendingBodyGoalReader candidates,
    IServiceScopeFactory scopes,
    JobExecutionObserver observer,
    ILogger<PendingBodyGoalsJob> logger) {
    internal const string JobName = "users.pending_body_goals";

    [AutomaticRetry(Attempts = RecurringJobExecutionPolicy.CleanupRetryAttempts, OnAttemptsExceeded = AttemptsExceededAction.Fail)]
    [DisableConcurrentExecution(RecurringJobExecutionPolicy.CleanupConcurrencyTimeoutSeconds)]
    public async Task Execute(CancellationToken cancellationToken = default) {
        Stopwatch stopwatch = observer.Start(JobName);
        int completed = 0;
        int failed = 0;
        try {
            cancellationToken.ThrowIfCancellationRequested();
            await foreach (Guid userId in candidates.GetDueUserIdsAsync(observer.UtcNow, cancellationToken)) {
                cancellationToken.ThrowIfCancellationRequested();
                try {
                    // A failed owner must not leave tracked writes in the next owner's unit of work.
                    await using AsyncServiceScope scope = scopes.CreateAsyncScope();
                    ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
                    if (await sender.Send(new ActivatePendingBodyGoalsCommand(userId), cancellationToken)) {
                        completed++;
                    }
                } catch (Exception exception) when (!cancellationToken.IsCancellationRequested) {
                    failed++;
                    logger.LogError(exception, "Pending body goal activation failed. The next run will retry the owner.");
                }
            }

            if (failed > 0) {
                observer.RecordBatchFailure(JobName, completed, failed);
                return;
            }
            observer.RecordSuccess(JobName, processed: completed);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            observer.RecordCanceled(JobName);
            throw;
        } catch (Exception exception) {
            logger.LogError(exception, "Pending body goal discovery failed.");
            observer.RecordFailure(JobName);
            throw;
        } finally {
            JobExecutionObserver.RecordDuration(JobName, stopwatch);
        }
    }
}
