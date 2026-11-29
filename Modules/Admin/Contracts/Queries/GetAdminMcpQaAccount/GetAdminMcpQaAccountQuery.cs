using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpQaAccount;

public sealed record GetAdminMcpQaAccountQuery(Guid ActorUserId, Guid OperationId) : IRequest<Result<AdminMcpQaAccountModel>>;
