using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.DeleteMeal;

public record DeleteMealCommand(Guid? UserId, Guid MealId) : ICommand<Result>, IUserRequest {
    public string? ExpectedRevision { get; init; }
    public string? ExpectedPlanEntryRevision { get; init; }
}
