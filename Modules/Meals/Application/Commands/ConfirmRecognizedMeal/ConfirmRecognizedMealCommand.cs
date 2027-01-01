using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Application.Commands.CreateMeal;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.ConfirmRecognizedMeal;

public sealed record ConfirmRecognizedMealCommand(Guid OperationId, CreateMealCommand Meal)
    : ICommand<Result<MealModel>>, IUserRequest {
    public Guid? UserId => Meal.UserId;
}
