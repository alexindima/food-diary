using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Common;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminRegistrationConversion;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminRegistrationConversion;

public sealed class GetAdminRegistrationConversionQueryHandler(IAdminDashboardMetricsReader metrics, TimeProvider clock)
    : IRequestHandler<GetAdminRegistrationConversionQuery, Result<AdminRegistrationConversionModel>> {
    public async Task<Result<AdminRegistrationConversionModel>> Handle(GetAdminRegistrationConversionQuery request, CancellationToken cancellationToken) {
        DateTime observedAtUtc = clock.GetUtcNow().UtcDateTime;
        Result<AdminRegistrationPeriod> range = AdminRegistrationPeriod.Resolve(request.From, request.To, request.TimeZoneId, observedAtUtc);
        if (range.IsFailure) {
            return Result.Failure<AdminRegistrationConversionModel>(range.Error);
        }

        AdminRegistrationPeriod period = range.Value;
        DateTime toUtcExclusive = period.ToUtcExclusive;
        if (request.RegisteredBeforeUtc is { } registeredBefore) {
            DateTime cutoffUtc = registeredBefore.UtcDateTime;
            if (cutoffUtc < period.FromUtc || cutoffUtc > observedAtUtc) {
                return Result.Failure<AdminRegistrationConversionModel>(Errors.Validation.Invalid("registeredBeforeUtc",
                    "Choose a cutoff between the start of the registration period and the current instant."));
            }
            toUtcExclusive = cutoffUtc < toUtcExclusive ? cutoffUtc : toUtcExclusive;
        }

        AdminRegistrationConversionCounts counts = await metrics.GetRegistrationConversionAsync(
            period.FromUtc, toUtcExclusive, observedAtUtc, cancellationToken);
        decimal? paidConversionRate = counts.RegistrationCount == 0 ? null : (decimal)counts.PayingUserCount / counts.RegistrationCount;
        return Result.Success(new AdminRegistrationConversionModel(period.From, period.To, period.TimeZoneId,
            period.FromUtc, toUtcExclusive, observedAtUtc, period.IncludesCurrentDay,
            counts.RegistrationCount, counts.EmailConfirmedCount, counts.PayingUserCount, counts.TrialStartedCount,
            counts.ActiveManualPremiumCount, paidConversionRate));
    }
}
