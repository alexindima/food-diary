using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Fasting.Application.Mappings;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Fasting.Contracts.Queries.ReadFastingOverview;
using FoodDiary.Modules.Fasting.Application.Services;

namespace FoodDiary.Modules.Fasting.Application.Queries.ReadFastingOverview;

public sealed class ReadFastingOverviewQueryHandler(IFastingOccurrenceReadModelRepository fastingOccurrenceRepository,
    IFastingCheckInReadModelRepository fastingCheckInRepository,
    IFastingAnalyticsService fastingAnalyticsService,
    TimeProvider dateTimeProvider,
    IReadSnapshotExecutor snapshots) : IQueryHandler<ReadFastingOverviewQuery, FastingOverviewModel> {
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(15), MaximumQueries: 20);

    public Task<FastingOverviewModel> Handle(ReadFastingOverviewQuery request, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(SnapshotBudget, token => ReadAsync(request.UserId, token), cancellationToken);

    private async Task<FastingOverviewModel> ReadAsync(UserId userId, CancellationToken cancellationToken) {
        DateTime now = dateTimeProvider.GetUtcNow().UtcDateTime;
        FastingOccurrenceReadModel? current = await GetCurrentOccurrenceAsync(userId, cancellationToken);
        IReadOnlyList<FastingCheckInReadModel> currentCheckIns = current is null
            ? []
            : await GetCheckInsAsync(current, cancellationToken);
        (FastingStatsModel stats, IReadOnlyList<FastingDayModel> week) = await fastingAnalyticsService.GetStatsAsync(userId, now, cancellationToken);
        FastingInsightsModel insights = await fastingAnalyticsService.GetInsightsAsync(userId, now, current, cancellationToken);
        PagedResponse<FastingSessionModel> history = await fastingAnalyticsService.GetHistoryAsync(
            userId,
            1,
            OverviewHistoryPageSize,
            fromUtc: null,
            toUtc: null,
            sessionId: null,
            cancellationToken);

        return new FastingOverviewModel(
            current?.ToModel(current.Plan, currentCheckIns),
            stats,
            insights,
            history) { Week = week };
    }

    private const int OverviewHistoryPageSize = 10;

    private Task<FastingOccurrenceReadModel?> GetCurrentOccurrenceAsync(
        UserId userId,
        CancellationToken cancellationToken) =>
        fastingOccurrenceRepository.GetCurrentReadModelAsync(userId, cancellationToken);

    private Task<IReadOnlyList<FastingCheckInReadModel>> GetCheckInsAsync(
        FastingOccurrenceReadModel occurrence,
        CancellationToken cancellationToken) =>
        fastingCheckInRepository.GetByOccurrenceIdReadModelsAsync([occurrence.Id], cancellationToken);

}
