using System.Text.Json.Serialization;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record RepeatMealHttpRequest(
    [property: JsonRequired]
    [RecordedDate] DateTime TargetDate,
    string? MealType = null,
    double Servings = 1,
    string? ExpectedRevision = null);
