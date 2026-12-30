using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Meals.Presentation.Responses;

public sealed record RepeatedMealDayHttpResponse(
    [property: JsonRequired] string UndoToken,
    [property: JsonRequired] DateTime UndoUntilUtc,
    [property: JsonRequired] int Count);
