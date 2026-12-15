using System.Diagnostics;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Commands.CleanupDeletedUsers;
using Hangfire;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Services;

public sealed class UserCleanupJob(
    ISender sender,
    IOptions<UserCleanupOptions> options,
    JobExecutionObserver observer,
    ILogger<UserCleanupJob> logger) {
    internal const string JobName = "users.cleanup";

    [AutomaticRetry(Attempts = RecurringJobExecutionPolicy.CleanupRetryAttempts, OnAttemptsExceeded = AttemptsExceededAction.Fail)]
    [DisableConcurrentExecution(RecurringJobExecutionPolicy.CleanupConcurrencyTimeoutSeconds)]
    public async Task Execute(CancellationToken cancellationToken = default) {
        Stopwatch stopwatch = observer.Start(JobName);
        UserCleanupOptions settings = options.Value;
        int retentionDays = settings.RetentionDays > 0 ? settings.RetentionDays : 30;
        int batchSize = settings.BatchSize > 0 ? settings.BatchSize : 1;
        DateTime olderThanUtc = observer.UtcNow.AddDays(-retentionDays);
        Guid? reassignUserId = ParseReassignUserId(settings);
        UserCleanupResult result;

        try {
            cancellationToken.ThrowIfCancellationRequested();
            result = await sender.Send(new CleanupDeletedUsersCommand(olderThanUtc, batchSize, reassignUserId), cancellationToken);
            if (result.Failed > 0) {
                logger.LogWarning("User cleanup examined {Examined} accounts with {Deleted} deleted, {Skipped} skipped and {Failed} failed.",
                    result.Examined, result.Deleted, result.Skipped, result.Failed);
            } else if (result.Examined > 0) {
                logger.LogInformation("Removed {Deleted} users deleted before {OlderThan} and skipped {Skipped}.",
                    result.Deleted, olderThanUtc, result.Skipped);
            }
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            logger.LogInformation("User cleanup job was canceled.");
            observer.RecordCanceled(JobName);
            throw;
        } catch (Exception ex) {
            logger.LogError(ex, "User cleanup job failed.");
            observer.RecordFailure(JobName);
            throw;
        } finally {
            JobExecutionObserver.RecordDuration(JobName, stopwatch);
        }

        observer.RecordCleanupOutcome(JobName, result.Deleted, result.Skipped, result.Failed);
    }

    private static Guid? ParseReassignUserId(UserCleanupOptions settings) {
        return !string.IsNullOrWhiteSpace(settings.ReassignUserId)
            && Guid.TryParse(settings.ReassignUserId, out Guid parsed)
            ? parsed
            : null;
    }
}
