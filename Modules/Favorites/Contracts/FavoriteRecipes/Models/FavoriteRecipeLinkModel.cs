namespace FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Models;

public sealed record FavoriteRecipeLinkModel(
    Guid Id, Guid RecipeId, double? PreferredServings, string? PreferredServingRevision) {
    public double? ServingsFor(string? currentRevision) =>
        currentRevision is not null && string.Equals(currentRevision, PreferredServingRevision, StringComparison.Ordinal)
            ? PreferredServings : null;
}
