using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Models;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminImpersonationSessions;

public sealed record GetAdminImpersonationSessionsQuery(
    int Page,
    int Limit,
    string? Search, DateTimeOffset? FromUtc = null, DateTimeOffset? ToUtc = null, Guid? ActorId = null, Guid? TargetId = null,
    string? Sort = null)
    : IQuery<Result<PagedResponse<AdminImpersonationSessionReadModel>>>;
