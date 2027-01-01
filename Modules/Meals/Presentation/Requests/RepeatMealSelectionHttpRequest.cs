using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record RepeatMealSelectionHttpRequest(
    [property: JsonRequired] [RecordedDate] DateTime TargetDate,
    [property: JsonRequired] [Required] string MealType,
    [property: JsonRequired] [Required] string ExpectedRevision,
    double Servings = 1,
    IReadOnlyList<RepeatMealSelectionItemHttpRequest>? Items = null,
    bool AllowDuplicate = false,
    string? TimeZoneId = null);
