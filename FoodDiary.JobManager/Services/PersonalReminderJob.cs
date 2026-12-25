using System.Diagnostics;
using FoodDiary.Mediator;
using FoodDiary.Modules.Notifications.Contracts.Commands.SendPersonalReminders;
using Hangfire;

namespace FoodDiary.JobManager.Services;

public sealed class PersonalReminderJob(ISender sender, JobExecutionObserver observer) {
    internal const string JobName = "notifications.personal_reminders";

    [AutomaticRetry(Attempts = RecurringJobExecutionPolicy.CleanupRetryAttempts, OnAttemptsExceeded = AttemptsExceededAction.Fail)]
    [DisableConcurrentExecution(RecurringJobExecutionPolicy.CleanupConcurrencyTimeoutSeconds)]
    public async Task Execute(CancellationToken cancellationToken = default) {
        Stopwatch stopwatch = observer.Start(JobName);
        try {
            cancellationToken.ThrowIfCancellationRequested();
            int processed = await sender.Send(new SendPersonalRemindersCommand(), cancellationToken);
            observer.RecordSuccess(JobName, processed: processed);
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
