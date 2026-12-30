using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record UndoRepeatedMealDayHttpRequest([property: JsonRequired] string UndoToken);
