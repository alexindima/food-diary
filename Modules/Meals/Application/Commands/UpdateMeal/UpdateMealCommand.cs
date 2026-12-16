using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Service.Contracts.Models;

namespace FoodDiary.Modules.Meals.Application.Commands.UpdateMeal;

public record UpdateMealCommand(
    Guid? UserId,
    Guid MealId,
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
    int PostMealSatietyLevel) : ICommand<Result<MealModel>>, IUserRequest, ISerializableAtomicCommand {
    public string ExpectedRevision { get; init; } = string.Empty;
    public bool MealTypeSpecified { get; init; } = true;
    public bool CommentSpecified { get; init; } = true;
    public bool ImageSpecified { get; init; } = true;
    public bool PreMealSatietyLevelSpecified { get; init; } = true;
    public bool PostMealSatietyLevelSpecified { get; init; } = true;
    public bool IsNutritionAutoCalculatedSpecified { get; init; } = true;
    public bool ItemsSpecified { get; init; } = true;
    public bool AiSessionsSpecified { get; init; } = true;
    public bool PreserveContents => !ItemsSpecified && !AiSessionsSpecified;
}
