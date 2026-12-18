using FoodDiary.Mediator;

namespace FoodDiary.Modules.Meals.Contracts.Queries.IsMealRecognitionReserved;

/// <summary>Checks global operation identity without exposing the owner or any meal details.</summary>
public sealed record IsMealRecognitionReservedQuery(Guid OperationId) : IRequest<bool>;
