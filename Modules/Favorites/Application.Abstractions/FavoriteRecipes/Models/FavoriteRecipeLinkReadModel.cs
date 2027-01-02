namespace FoodDiary.Modules.Favorites.Application.Abstractions.FavoriteRecipes.Models;

public sealed record FavoriteRecipeLinkReadModel(
    Guid Id, Guid RecipeId, double? PreferredServings, string? PreferredServingRevision);
