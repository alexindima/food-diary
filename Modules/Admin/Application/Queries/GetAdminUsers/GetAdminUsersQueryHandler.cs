using FoodDiary.Modules.Admin.Application.Mappings;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Admin.Application.Services;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Common;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminUsers;

public sealed class GetAdminUsersQueryHandler(IAdminUserPageReader reader, TimeProvider clock)
    : IQueryHandler<GetAdminUsersQuery, Result<PagedResponse<AdminUserModel>>> {
    public async Task<Result<PagedResponse<AdminUserModel>>> Handle(
        GetAdminUsersQuery query,
        CancellationToken cancellationToken) {
        int page = PaginationPolicy.NormalizePage(query.Page);
        int limit = PaginationPolicy.NormalizePageSizeOrDefault(query.Limit);

        DateTime nowUtc = clock.GetUtcNow().UtcDateTime;
        AdminUserPage result = await reader.GetPageAsync(
            new AdminUserPageRequest(query.Search, page, limit, query.Status, query.Filter ?? new UserAdministrationFilter(),
                nowUtc, query.FeedbackCandidatesOnly ? AdminDiaryFeedbackCandidateCriteria.At(nowUtc) : null,
                query.ExpiredTrialWithoutSubscriptionOnly), cancellationToken);
        int totalPages = (int)Math.Ceiling(result.TotalItems / (double)limit);
        return Result.Success(new PagedResponse<AdminUserModel>(
            [.. result.Items.Select(user => user.ToAdminModelWithPremiumAccess(result.PremiumAccess, nowUtc))],
            page, limit, totalPages, result.TotalItems));
    }
}
