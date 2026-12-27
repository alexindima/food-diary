using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;
using FoodDiary.Modules.Ai.Contracts.Queries.WasWeeklyReportReleased;

namespace FoodDiary.Modules.Ai.Application.Queries.WasWeeklyReportReleased;

public sealed class WasWeeklyReportReleasedQueryHandler(IAiQuotaReleaseReader quota)
    : IRequestHandler<WasWeeklyReportReleasedQuery, bool> {
    public Task<bool> Handle(WasWeeklyReportReleasedQuery request, CancellationToken cancellationToken) =>
        quota.WasReleasedAsync(WeeklyReportIdentity.RequestId(request.Owner, request.ReportId, request.Attempt), cancellationToken);
}
