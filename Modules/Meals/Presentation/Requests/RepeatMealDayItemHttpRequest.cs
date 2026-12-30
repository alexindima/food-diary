using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record RepeatMealDayItemHttpRequest(
    [property: JsonRequired] Guid MealId,
    [property: JsonRequired] string ExpectedRevision,
    [property: JsonRequired] double Servings,
    bool AllowDuplicate = false);
