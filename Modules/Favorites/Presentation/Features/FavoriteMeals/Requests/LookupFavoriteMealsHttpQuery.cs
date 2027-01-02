using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Favorites.Presentation.Features.FavoriteMeals.Requests;

public sealed record LookupFavoriteMealsHttpQuery {
    [FromQuery(Name = "mealIds")]
    public Guid[] MealIds { get; init; } = [];
}
