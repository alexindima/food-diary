namespace FoodDiary.Modules.Recipes.Application.Common;

public record RecipeStepInput(
    int Order,
    string Description,
    string? Title,
    string? ImageUrl,
    Guid? ImageAssetId,
    IReadOnlyList<RecipeIngredientInput> Ingredients) {
    public IReadOnlyList<Guid>? ImageAssetIds { get; init; }

    public bool IsIngredientGroup() =>
        Order <= 1 && Description is "" && Ingredients is { Count: > 0 }
        && string.IsNullOrWhiteSpace(Title) && string.IsNullOrWhiteSpace(ImageUrl)
        && ImageAssetId is null && ImageAssetIds is null or { Count: 0 };
}
