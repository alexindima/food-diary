using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Meals.Presentation.Responses;

public sealed record UndoneMealDayHttpResponse([property: JsonRequired] int Count);
