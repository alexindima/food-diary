using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record CreatePlannedMealHttpRequest(
    Guid PlanMealId, [property: JsonRequired] DateOnly Date, Guid RecipeId, string ExpectedRecipeRevision, double Servings);
