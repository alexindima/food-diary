using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using Hangfire;

namespace FoodDiary.JobManager.Services;

public sealed class WeeklyNutritionAnalysisNotificationJob(WeeklyAnalysisOptions options, WeeklyAnalysisDelivery delivery,
    IServiceScopeFactory scopes, WeeklyAnalysisJobRunner runner, ILogger<WeeklyNutritionAnalysisNotificationJob> logger) {
    internal const string JobName = "weekly_analysis.notification";

    [AutomaticRetry(Attempts = 0)]
    [DisableConcurrentExecution(60)]
    public Task Execute(CancellationToken cancellationToken = default) =>
        runner.RunAsync(JobName, options.NotificationEnabled, DeliverAsync, cancellationToken);

    private async Task<int> DeliverAsync(CancellationToken cancellationToken) {
        DateTime? after = null;
        Guid cursor = Guid.Empty;
        int delivered = 0;
        int failures = 0;
        while (true) {
            IReadOnlyList<(UserId Owner, Guid ReportId, DateTime Due)> page = await delivery.DueAsync(after, cursor, cancellationToken);
            if (page.Count == 0) {
                break;
            }
            foreach ((UserId owner, Guid reportId, DateTime due) in page) {
                after = due;
                cursor = reportId;
                try {
                    if (await PublishAsync(owner, reportId, cancellationToken)) {
                        delivered++;
                    }
                } catch (Exception error) when (!cancellationToken.IsCancellationRequested) {
                    failures++;
                    logger.LogWarning("Weekly notification deferred after {ErrorType}", error.GetType().Name);
                }
            }
        }
        if (failures > 0) {
            throw new InvalidOperationException("Some weekly notifications remain pending.");
        }
        return delivered;
    }

    private async Task<bool> PublishAsync(UserId owner, Guid reportId, CancellationToken token) {
        await using AsyncServiceScope scope = scopes.CreateAsyncScope();
        INotificationWriter writer = scope.ServiceProvider.GetRequiredService<INotificationWriter>();
        WeeklyAnalysisDelivery publisher = scope.ServiceProvider.GetRequiredService<WeeklyAnalysisDelivery>();
        return await publisher.DeliverAsync(owner, reportId, (recipient, id, inner) =>
            writer.AddAsync(new NotificationRequest(recipient, NotificationIntent.WeeklyNutritionAnalysisReady(id)),
                sendWebPush: false, inner), token);
    }
}
