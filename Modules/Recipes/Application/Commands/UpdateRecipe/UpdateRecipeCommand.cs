using System.Text.Json.Serialization;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Results;
using FoodDiary.Modules.Recipes.Application.Common;
using FoodDiary.Modules.Recipes.Application.Models;

namespace FoodDiary.Modules.Recipes.Application.Commands.UpdateRecipe;

public record UpdateRecipeCommand(
    Guid? UserId,
    Guid RecipeId,
    string? Name,
    string? Description,
    bool ClearDescription,
    string? Comment,
    bool ClearComment,
    string? Category,
    bool ClearCategory,
    string? ImageUrl,
    bool ClearImageUrl,
    Guid? ImageAssetId,
    bool ClearImageAssetId,
    int? PrepTime,
    int? CookTime,
    int? Servings,
    string? Visibility,
    bool CalculateNutritionAutomatically,
    double? ManualCalories,
    double? ManualProteins,
    double? ManualFats,
    double? ManualCarbs,
    double? ManualFiber,
    double? ManualAlcohol,
    IReadOnlyList<RecipeStepInput>? Steps) : ICommand<Result<RecipeModel>>, IUserRequest {
    // Moderation stores the proposed content. Its claim has its own revision check.
    [JsonIgnore]
    public string ExpectedRevision { get; init; } = string.Empty;
    public double? CookedWeightGrams { get; init; }
    public bool ClearCookedWeightGrams { get; init; }
    public bool ClearPrepTime { get; init; }
    public bool ClearCookTime { get; init; }
    public bool? LanguageConfirmed { get; init; }
    public string? Language { get; init; }
    public IReadOnlyList<Guid>? ImageAssetIds { get; init; }
    internal RecipePublicationClaim? ApprovedPublication { get; init; }
}
