using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpAccountSupport;

public sealed record GetAdminMcpAccountSupportQuery(Guid ActorUserId, string Email)
    : IRequest<Result<AdminMcpAccountSupportModel>>;
