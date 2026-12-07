using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Application.Contracts.Common.Models;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminUsers;

public sealed record GetAdminUsersQuery(
    int Page,
    int Limit,
    string? Search,
    UserAccountStatusFilter Status,
    UserAdministrationFilter? Filter = null,
    bool FeedbackCandidatesOnly = false,
    bool ExpiredTrialWithoutSubscriptionOnly = false)
    : IQuery<Result<PagedResponse<AdminUserModel>>>;
