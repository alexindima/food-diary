using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Queries.LookupAdminMcpUser;

public sealed record LookupAdminMcpUserQuery(Guid ActorUserId, string Email) : IRequest<Result<AdminMcpUserModel>>;
