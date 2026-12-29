using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.UpdatePlannedMeal;

public sealed record UpdatePlannedMealCommand(Guid? UserId, Guid MealId, string ExpectedRevision, double Servings)
    : ICommand<Result<PlannedMealEntry>>, IUserRequest, ISerializableAtomicCommand;
