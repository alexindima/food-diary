using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpOperation;

public sealed record GetAdminMcpOperationQuery(Guid ActorUserId, Guid OperationId) : IRequest<Result<AdminMcpOperationModel>>;
