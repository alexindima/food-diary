using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Service.Contracts.Models;

namespace FoodDiary.Modules.Meals.Application.Commands.CreateMeal;

public record CreateMealCommand(
    Guid? UserId,
    DateTime Date,
    string? MealType,
    string? Comment,
    string? ImageUrl,
    Guid? ImageAssetId,
    IReadOnlyList<MealItemInput> Items,
    IReadOnlyList<MealAiSessionInput> AiSessions,
    bool IsNutritionAutoCalculated,
    double? ManualCalories,
    double? ManualProteins,
    double? ManualFats,
    double? ManualCarbs,
    double? ManualFiber,
    double? ManualAlcohol,
    int PreMealSatietyLevel,
    int PostMealSatietyLevel) : ICommand<Result<MealModel>>, IUserRequest, IIdempotentAtomicCommand, ISerializableAtomicCommand {
    public AtomicOperation? Operation { get; init; }
}
