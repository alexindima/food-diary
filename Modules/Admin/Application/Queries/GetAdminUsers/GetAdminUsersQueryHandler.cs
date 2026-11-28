using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Queries.GetFilteredUsersForAdministration;
using FoodDiary.Modules.Users.Contracts.Queries.GetUsersForAdministration;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Admin.Application.Mappings;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminUsers;

public sealed class GetAdminUsersQueryHandler(ISender userReadService, IAdminUserDiaryActivityReader diaryActivity, TimeProvider clock)
    : IQueryHandler<GetAdminUsersQuery, Result<PagedResponse<AdminUserModel>>> {
    public async Task<Result<PagedResponse<AdminUserModel>>> Handle(
        GetAdminUsersQuery query,
        CancellationToken cancellationToken) {
        int page = PaginationPolicy.NormalizePage(query.Page);
        int limit = PaginationPolicy.NormalizePageSizeOrDefault(query.Limit);

        UserAdministrationFilter? filter = query.Filter;
        if (query.FeedbackCandidatesOnly) {
            DateTime nowUtc = clock.GetUtcNow().UtcDateTime;
            IReadOnlyList<UserId> candidateIds = await diaryActivity.GetFeedbackCandidateIdsAsync(
                registeredSinceUtc: nowUtc.AddDays(-30), inactiveThroughUtc: nowUtc.AddDays(-7), minimumActiveDays: 2, cancellationToken);
            filter = (filter ?? new UserAdministrationFilter()) with { IncludedUserIds = candidateIds };
        }

        (IReadOnlyList<UserAdminReadModel> items, int totalItems) = filter is null
            ? await userReadService.Send(new GetUsersForAdministrationQuery(Search: query.Search, Page: page, Limit: limit, Status: query.Status), cancellationToken)
            : await userReadService.Send(new GetFilteredUsersForAdministrationQuery(Search: query.Search, Page: page, Limit: limit, Status: query.Status, Filter: filter), cancellationToken);
        int totalPages = (int)Math.Ceiling(totalItems / (double)limit);
        var response = new PagedResponse<AdminUserModel>([.. items.Select(AdminUserMappings.ToAdminModel)], page, limit, totalPages, totalItems);
        return Result.Success(response);
    }
}
