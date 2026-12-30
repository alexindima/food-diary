using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record RepeatMealDayVersionHttpRequest(
    [property: JsonRequired] Guid MealId,
    [property: JsonRequired] string ExpectedRevision);
