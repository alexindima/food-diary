using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Services;

public interface IFastingAnalyticsService {
    Task<(FastingStatsModel Stats, IReadOnlyList<FastingDayModel> Week)> GetStatsAsync(
        UserId userId, DateTime nowUtc, CancellationToken cancellationToken);

    Task<FastingInsightsModel> GetInsightsAsync(
        UserId userId,
        DateTime nowUtc,
        FastingOccurrenceReadModel? current,
        CancellationToken cancellationToken);

    Task<PagedResponse<FastingSessionModel>> GetHistoryAsync(
        UserId userId,
        int page,
        int limit,
        DateTime? fromUtc,
        DateTime? toUtc,
        Guid? sessionId,
        CancellationToken cancellationToken);
}
