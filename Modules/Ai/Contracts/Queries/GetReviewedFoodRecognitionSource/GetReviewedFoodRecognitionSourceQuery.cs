using FoodDiary.Mediator;
using FoodDiary.Results;

namespace FoodDiary.Modules.Ai.Contracts.Queries.GetReviewedFoodRecognitionSource;

/// <summary>Resolves only the source photo for a meal whose portions and nutrients the user reviewed.</summary>
public sealed record GetReviewedFoodRecognitionSourceQuery(Guid UserId, Guid JobId) : IRequest<Result<Guid>>;
