using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Favorites.Presentation.Features.FavoriteRecipes.Requests;

public sealed record UpdateFavoriteRecipeHttpRequest(
    [property: JsonRequired] double? PreferredServings,
    [property: JsonRequired] string ExpectedServingRevision);
