using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Common;

namespace FoodDiary.Modules.Fasting.Application.Services;

public sealed class FastingAnalyticsService(
    IFastingOccurrenceReadModelRepository fastingOccurrenceRepository,
    IFastingCheckInReadModelRepository fastingCheckInRepository,
    IUserLocalDayReader calendar,
    IReadSnapshotExecutor snapshots)
    : IFastingAnalyticsService {
    private const int AnalysisDays = 90;
    private static readonly ReadSnapshotBudget SnapshotBudget = new(TimeSpan.FromSeconds(10), MaximumQueries: 8);

    public Task<(FastingStatsModel Stats, IReadOnlyList<FastingDayModel> Week)> GetStatsAsync(
        UserId userId, DateTime nowUtc, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(SnapshotBudget, async token => {
            TimeZoneInfo zone = await calendar.GetTimeZoneAsync(userId, token);
            DateOnly today = LocalCalendar.DateAt(nowUtc, zone);
            DateTime start = LocalCalendar.StartOfDayUtc(today.AddDays(-29), zone);
            IReadOnlyList<FastingOccurrenceReadModel> recent = await fastingOccurrenceRepository.GetByUserReadModelsAsync(
                userId, from: start, to: nowUtc, cancellationToken: token);
            IReadOnlyList<FastingOccurrenceAnalysis> analyses = await BuildAnalysesAsync(recent, token);
            return await FastingStatsCalculator.CreateAsync(
                fastingOccurrenceRepository.GetOutcomesAsync(userId, token), analyses, today, zone, token);
        }, cancellationToken);

    public async Task<FastingInsightsModel> GetInsightsAsync(
        UserId userId,
        DateTime nowUtc,
        FastingOccurrenceReadModel? current,
        CancellationToken cancellationToken) {
        IReadOnlyList<FastingOccurrenceReadModel> history = await fastingOccurrenceRepository.GetByUserReadModelsAsync(
            userId,
            from: nowUtc.AddDays(-AnalysisDays),
            to: nowUtc,
            cancellationToken: cancellationToken);
        IReadOnlyList<FastingOccurrenceAnalysis> analyses = await BuildAnalysesAsync(history, cancellationToken);
        IReadOnlyList<FastingOccurrenceAnalysis> currentAnalyses = current is null
            ? []
            : await BuildAnalysesAsync([current], cancellationToken);
        FastingCheckInSnapshot? currentLatestCheckIn = currentAnalyses.Count > 0 ? currentAnalyses[0].LatestCheckIn : null;

        return new FastingInsightsModel(
            FastingInsightBuilder.BuildAlerts(current, currentLatestCheckIn, nowUtc),
            FastingInsightBuilder.BuildInsights(analyses));
    }

    public Task<PagedResponse<FastingSessionModel>> GetHistoryAsync(
        UserId userId,
        int page,
        int limit,
        DateTime? fromUtc,
        DateTime? toUtc,
        Guid? sessionId,
        CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(SnapshotBudget,
            token => ReadHistoryAsync(userId, page, limit, fromUtc, toUtc, sessionId, token), cancellationToken);

    private async Task<PagedResponse<FastingSessionModel>> ReadHistoryAsync(
        UserId userId,
        int page,
        int limit,
        DateTime? fromUtc,
        DateTime? toUtc,
        Guid? sessionId,
        CancellationToken cancellationToken) {
        (IReadOnlyList<FastingOccurrenceReadModel> occurrences, int totalItems) = await fastingOccurrenceRepository.GetPagedByUserReadModelsAsync(
            userId,
            page: page,
            limit: limit,
            from: fromUtc,
            to: toUtc,
            sessionId: sessionId,
            cancellationToken: cancellationToken);
        IReadOnlyDictionary<FastingOccurrenceId, IReadOnlyList<FastingCheckInReadModel>> checkInsByOccurrence = await GetCheckInsByOccurrenceAsync(occurrences.Select(static occurrence => occurrence.Id).ToArray(), cancellationToken);
        return FastingHistoryResponseBuilder.Build(occurrences, checkInsByOccurrence, page, limit, totalItems);
    }

    private async Task<IReadOnlyList<FastingOccurrenceAnalysis>> BuildAnalysesAsync(
        IReadOnlyList<FastingOccurrenceReadModel> occurrences,
        CancellationToken cancellationToken) {
        if (occurrences.Count == 0) {
            return [];
        }

        IReadOnlyDictionary<FastingOccurrenceId, IReadOnlyList<FastingCheckInReadModel>> checkInsByOccurrence = await GetCheckInsByOccurrenceAsync(occurrences.Select(static occurrence => occurrence.Id).ToArray(), cancellationToken);
        return FastingOccurrenceAnalysisBuilder.Build(occurrences, checkInsByOccurrence);
    }

    private async Task<IReadOnlyDictionary<FastingOccurrenceId, IReadOnlyList<FastingCheckInReadModel>>> GetCheckInsByOccurrenceAsync(
        IReadOnlyCollection<FastingOccurrenceId> occurrenceIds,
        CancellationToken cancellationToken) {
        if (occurrenceIds.Count == 0) {
            return new Dictionary<FastingOccurrenceId, IReadOnlyList<FastingCheckInReadModel>>();
        }

        IReadOnlyList<FastingCheckInReadModel> checkIns = await fastingCheckInRepository
            .GetByOccurrenceIdReadModelsAsync(occurrenceIds, cancellationToken);

        return FastingCheckInLookup.Create(checkIns);
    }
}
