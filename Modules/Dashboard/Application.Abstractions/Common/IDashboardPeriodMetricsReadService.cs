using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dashboard.Application.Abstractions.Common;

public interface IDashboardPeriodMetricsReadService {
    /// <summary>
    /// Compare adjacent periods expressed as inclusive calendar dates at UTC midnight.
    /// Weight and waist count measurements, hydration counts logged local days,
    /// and fasting counts completed sessions by their end time.
    /// </summary>
    Task<(DashboardPeriodMetricsModel Current, DashboardPeriodMetricsModel Previous)> GetAsync(
        UserId userId,
        DateTime previousFrom,
        DateTime currentFrom,
        DateTime currentTo,
        TimeZoneInfo timeZone,
        bool includeWeight,
        bool includeWaist,
        bool includeHydration,
        bool includeFasting,
        CancellationToken cancellationToken);
}
