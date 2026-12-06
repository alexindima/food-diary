using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Identity.Contracts.Authentication.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminUserLoginEvents;

public sealed record GetAdminUserLoginEventsQuery(
    int Page,
    int Limit,
    Guid? UserId,
    string? Search, DateTimeOffset? FromUtc = null, DateTimeOffset? ToUtc = null, string? Provider = null, string? Device = null,
    UserLoginEventSort Sort = UserLoginEventSort.LoggedInDescending) : IQuery<Result<PagedResponse<AdminUserLoginEventModel>>>;
