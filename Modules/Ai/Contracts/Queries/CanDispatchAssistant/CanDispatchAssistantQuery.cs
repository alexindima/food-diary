using FoodDiary.Mediator;

namespace FoodDiary.Modules.Ai.Contracts.Queries.CanDispatchAssistant;

public sealed record CanDispatchAssistantQuery(Guid Owner, Guid OperationId) : IRequest<bool>;
