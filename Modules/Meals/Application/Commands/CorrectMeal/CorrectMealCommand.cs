using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.CorrectMeal;

public sealed record CorrectMealCommand(
    Guid? UserId,
    Guid MealId,
    DateTime ExpectedDate,
    MealType? ExpectedMealType,
    DateTime? Date,
    MealType? MealType,
    MealAmountCorrection? Portion) : ICommand<Result<MealModel>>, IAtomicCommand, IUserRequest;
