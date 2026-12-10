using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpInboxMessage;

public sealed record GetAdminMcpInboxMessageQuery(Guid MessageId, int TextOffset) : IRequest<Result<AdminMcpInboxMessage>>;
