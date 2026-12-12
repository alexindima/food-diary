using System.Diagnostics;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Contracts.Commands.RenewDueSubscriptions;
using Hangfire;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Services;

public sealed class BillingRenewalJob(
    ISender sender,
    IOptions<BillingRenewalOptions> options,
    JobExecutionObserver observer,
    ILogger<BillingRenewalJob> logger) {
    internal const string JobName = "billing.renewal";

    [AutomaticRetry(Attempts = RecurringJobExecutionPolicy.CleanupRetryAttempts, OnAttemptsExceeded = AttemptsExceededAction.Fail)]
    [DisableConcurrentExecution(RecurringJobExecutionPolicy.CleanupConcurrencyTimeoutSeconds)]
    public async Task Execute(CancellationToken cancellationToken = default) {
        Stopwatch stopwatch = observer.Start(JobName);
        BillingRenewalOptions settings = options.Value;

        try {
            cancellationToken.ThrowIfCancellationRequested();

            if (!settings.Enabled) {
                JobExecutionObserver.RecordDisabled(JobName);
                return;
            }

            BillingRenewalRunResult result = await sender.Send(
                new RenewDueSubscriptionsCommand(settings.Provider, settings.BatchSize),
                cancellationToken);

            if (result.Processed > 0) {
                logger.LogInformation(
                    "Processed {Processed} billing renewals for provider {Provider}: renewed={Renewed}, failed={Failed}.",
                    result.Processed,
                    settings.Provider,
                    result.Renewed,
                    result.Failed);
            }

            if (result.Failed > 0) {
                observer.RecordBatchFailure(JobName, result.Processed - result.Failed, result.Failed);
                return;
            }
            observer.RecordSuccess(JobName, processed: result.Processed);
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            logger.LogInformation("Billing renewal job was canceled.");
            observer.RecordCanceled(JobName);
            throw;
        } catch (Exception ex) {
            logger.LogError(ex, "Billing renewal job failed.");
            observer.RecordFailure(JobName);
            throw;
        } finally {
            JobExecutionObserver.RecordDuration(JobName, stopwatch);
        }
    }
}
