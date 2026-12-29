using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.CreatePlannedMeal;

public sealed record CreatePlannedMealCommand(
    Guid? UserId, Guid PlanMealId, DateOnly Date, Guid RecipeId, string ExpectedRecipeRevision, double Servings)
    : ICommand<Result<PlannedMealEntry>>, IUserRequest, ISerializableAtomicCommand;
