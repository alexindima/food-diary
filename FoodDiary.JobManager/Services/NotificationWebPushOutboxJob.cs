using System.Diagnostics;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using Hangfire;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Services;

public sealed class NotificationWebPushOutboxJob(
    INotificationWebPushOutboxProcessor processor,
    IOptions<NotificationWebPushOutboxOptions> options,
    JobExecutionObserver observer,
    ILogger<NotificationWebPushOutboxJob> logger) {
    internal const string JobName = "notifications.web_push_outbox";

    [AutomaticRetry(Attempts = RecurringJobExecutionPolicy.CleanupRetryAttempts, OnAttemptsExceeded = AttemptsExceededAction.Fail)]
    [DisableConcurrentExecution(RecurringJobExecutionPolicy.CleanupConcurrencyTimeoutSeconds)]
    public async Task Execute(CancellationToken cancellationToken = default) {
        NotificationWebPushOutboxOptions settings = options.Value;
        Stopwatch stopwatch = observer.Start(JobName);

        try {
            cancellationToken.ThrowIfCancellationRequested();

            if (!settings.Enabled || processor.IsDeliveryPaused) {
                JobExecutionObserver.RecordDisabled(JobName);
                return;
            }

            int processed = await processor.ProcessDueAsync(settings.BatchSize, cancellationToken);
            if (processed > 0) {
                logger.LogInformation("Processed {ProcessedCount} notification web-push outbox messages.", processed);
            }

            observer.RecordSuccess(JobName, processed: processed);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            logger.LogInformation("Notification web-push outbox job was canceled.");
            observer.RecordCanceled(JobName);
            throw;
        } catch (Exception ex) {
            logger.LogError(ex, "Notification web-push outbox job failed.");
            observer.RecordFailure(JobName);
            throw;
        } finally {
            JobExecutionObserver.RecordDuration(JobName, stopwatch);
        }
    }
}
