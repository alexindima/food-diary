using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Models;

namespace FoodDiary.Modules.Dietologist.Application.Commands.CreateRecommendation;

public record CreateRecommendationCommand(
    Guid? UserId,
    Guid ClientUserId,
    string Text,
    Guid? MealId = null) : ICommand<Result<RecommendationModel>>, IUserRequest, IIdempotentAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
