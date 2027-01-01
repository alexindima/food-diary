using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Fasting.Application.Services;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Queries.GetFastingHistory;

public sealed class GetFastingHistoryQueryHandler(
    IFastingAnalyticsService fastingAnalyticsService,
    ICurrentUserAccessService currentUserAccessService)
    : IQueryHandler<GetFastingHistoryQuery, Result<PagedResponse<FastingSessionModel>>> {
    public async Task<Result<PagedResponse<FastingSessionModel>>> Handle(
        GetFastingHistoryQuery query, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<PagedResponse<FastingSessionModel>>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        return Result.Success(await fastingAnalyticsService.GetHistoryAsync(
            userId,
            PaginationPolicy.NormalizePage(query.Page),
            PaginationPolicy.NormalizePageSize(query.Limit, defaultPageSize: 1, maxPageSize: 50),
            NormalizeUtc(query.From),
            NormalizeUtc(query.To),
            query.SessionId,
            cancellationToken));
    }

    private static DateTime? NormalizeUtc(DateTime? value) =>
        value?.Kind == DateTimeKind.Unspecified
            ? DateTime.SpecifyKind(value.Value, DateTimeKind.Utc)
            : value?.ToUniversalTime();
}
