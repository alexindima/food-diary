using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Service.Contracts.Models;

namespace FoodDiary.Modules.Meals.Application.Commands.RepeatMeal;

public record RepeatMealCommand(
    Guid? UserId,
    Guid MealId,
    DateTime TargetDate,
    string? MealType,
    double Servings = 1,
    string? ExpectedRevision = null) : ICommand<Result<MealModel>>, IUserRequest, IIdempotentAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
