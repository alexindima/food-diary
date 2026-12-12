using System.Diagnostics;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Commands.CleanupAdminMcpDrafts;
using Hangfire;

namespace FoodDiary.JobManager.Services;

public sealed class AdminMcpDraftCleanupJob(ISender sender, JobExecutionObserver observer) {
    internal const string JobName = "admin.mcp_drafts_cleanup";

    [AutomaticRetry(Attempts = RecurringJobExecutionPolicy.CleanupRetryAttempts, OnAttemptsExceeded = AttemptsExceededAction.Fail)]
    [DisableConcurrentExecution(RecurringJobExecutionPolicy.CleanupConcurrencyTimeoutSeconds)]
    public async Task Execute(CancellationToken cancellationToken = default) {
        Stopwatch stopwatch = observer.Start(JobName);
        try {
            cancellationToken.ThrowIfCancellationRequested();
            DateTimeOffset cutoff = new DateTimeOffset(observer.UtcNow).AddHours(-24);
            int deleted = await sender.Send(new CleanupAdminMcpDraftsCommand(cutoff, BatchSize: 500, MaxBatches: 20),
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
