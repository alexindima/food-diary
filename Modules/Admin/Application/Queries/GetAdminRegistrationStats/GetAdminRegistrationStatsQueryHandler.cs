using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Common;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminRegistrationStats;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminRegistrationStats;

public sealed class GetAdminRegistrationStatsQueryHandler(IAdminDashboardMetricsReader metrics, TimeProvider clock)
    : IRequestHandler<GetAdminRegistrationStatsQuery, Result<AdminRegistrationStatsModel>> {
    public async Task<Result<AdminRegistrationStatsModel>> Handle(GetAdminRegistrationStatsQuery request, CancellationToken cancellationToken) {
        Result<AdminRegistrationPeriod> range = AdminRegistrationPeriod.Resolve(request.From, request.To, request.TimeZoneId, clock.GetUtcNow().UtcDateTime);
        if (range.IsFailure) {
            return Result.Failure<AdminRegistrationStatsModel>(range.Error);
        }

        AdminRegistrationPeriod period = range.Value;
        int count = await metrics.CountRegistrationsAsync(period.FromUtc, period.ToUtcExclusive, cancellationToken);
        return Result.Success(new AdminRegistrationStatsModel(period.From, period.To, period.TimeZoneId,
            period.FromUtc, period.ToUtcExclusive, count, period.IncludesCurrentDay));
    }
}
