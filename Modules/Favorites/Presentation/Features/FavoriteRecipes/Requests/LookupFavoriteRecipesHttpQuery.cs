using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Favorites.Presentation.Features.FavoriteRecipes.Requests;

public sealed record LookupFavoriteRecipesHttpQuery {
    [FromQuery(Name = "recipeIds")]
    public Guid[] RecipeIds { get; init; } = [];
}
