using FoodDiary.Mediator;
using FoodDiary.Modules.Images.Service.Contracts.Commands.CleanupOrphanImages;
using System.Diagnostics;
using Hangfire;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Services;

public sealed class ImageCleanupJob(
    ISender sender,
    IOptions<ImageCleanupOptions> options,
    JobExecutionObserver observer,
    ILogger<ImageCleanupJob> logger) {
    internal const string JobName = "images.cleanup";

    [AutomaticRetry(Attempts = RecurringJobExecutionPolicy.CleanupRetryAttempts, OnAttemptsExceeded = AttemptsExceededAction.Fail)]
    [DisableConcurrentExecution(RecurringJobExecutionPolicy.CleanupConcurrencyTimeoutSeconds)]
    public async Task Execute(CancellationToken cancellationToken = default) {
        Stopwatch stopwatch = observer.Start(JobName);
        ImageCleanupOptions settings = options.Value;
        int olderThanHours = settings.OlderThanHours > 0 ? settings.OlderThanHours : 12;
        int batchSize = settings.BatchSize > 0 ? settings.BatchSize : 1;
        DateTime olderThanUtc = observer.UtcNow.AddHours(-olderThanHours);
        ImageCleanupResult result;

        try {
            cancellationToken.ThrowIfCancellationRequested();
            result = await sender.Send(new CleanupOrphanImagesCommand(olderThanUtc, batchSize), cancellationToken);
            if (result.Failed > 0) {
                logger.LogWarning("Image cleanup finished with {Deleted} deleted, {Skipped} skipped and {Failed} failed.",
                    result.Deleted, result.Skipped, result.Failed);
            } else if (result.Deleted > 0) {
                logger.LogInformation("Removed {Count} orphaned image assets older than {OlderThan}", result.Deleted, olderThanUtc);
            }
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            logger.LogInformation("Image cleanup job was canceled.");
            observer.RecordCanceled(JobName);
            throw;
        } catch (Exception ex) {
            logger.LogError(ex, "Image cleanup job failed.");
            observer.RecordFailure(JobName);
            throw;
        } finally {
            JobExecutionObserver.RecordDuration(JobName, stopwatch);
        }

        observer.RecordCleanupOutcome(JobName, result.Deleted, result.Skipped, result.Failed);
    }
}
