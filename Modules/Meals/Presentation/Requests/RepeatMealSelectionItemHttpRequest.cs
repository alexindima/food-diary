using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record RepeatMealSelectionItemHttpRequest(
    [property: JsonRequired] Guid Id,
    [property: JsonRequired] double Amount);
