using System.Diagnostics;
using FoodDiary.Mediator;
using FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders;
using Hangfire;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Services;

public sealed class ClientTaskReminderJob(
    IServiceScopeFactory scopeFactory,
    TimeProvider timeProvider,
    IOptions<ClientTaskReminderOptions> options,
    JobExecutionObserver observer,
    ILogger<ClientTaskReminderJob> logger) {
    internal const string JobName = "dietologist.client_task_reminders";

    [AutomaticRetry(Attempts = RecurringJobExecutionPolicy.CleanupRetryAttempts, OnAttemptsExceeded = AttemptsExceededAction.Fail)]
    [DisableConcurrentExecution(RecurringJobExecutionPolicy.CleanupConcurrencyTimeoutSeconds)]
    public async Task Execute(CancellationToken cancellationToken = default) {
        Stopwatch stopwatch = observer.Start(JobName);
        try {
            if (!options.Value.Enabled) {
                JobExecutionObserver.RecordDisabled(JobName);
                return;
            }

            var request = new SendClientTaskRemindersCommand(timeProvider.GetUtcNow().UtcDateTime);
            int processed = 0;
            int count;
            do {
                cancellationToken.ThrowIfCancellationRequested();
                // Each dispatch commits its own notification/mark pairs. Requery the first unsent
                // page with the same cutoff, even when the next scope starts after a deadline.
                await using AsyncServiceScope scope = scopeFactory.CreateAsyncScope();
                ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
                count = await sender.Send(request, cancellationToken);
                processed = checked(processed + count);
            } while (count == SendClientTaskRemindersCommand.BatchSize);
            observer.RecordSuccess(JobName, processed: processed);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            logger.LogInformation("Client task reminder job was canceled.");
            observer.RecordCanceled(JobName);
            throw;
        } catch (Exception ex) {
            logger.LogError(ex, "Client task reminder job failed.");
            observer.RecordFailure(JobName);
            throw;
        } finally {
            JobExecutionObserver.RecordDuration(JobName, stopwatch);
        }
    }
}
