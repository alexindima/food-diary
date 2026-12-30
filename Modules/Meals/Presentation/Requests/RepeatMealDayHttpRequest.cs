using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Meals.Presentation.Requests;

public sealed record RepeatMealDayHttpRequest(
    [property: JsonRequired] DateOnly SourceDate,
    [property: JsonRequired] DateOnly TargetDate,
    [property: JsonRequired] string TimeZoneId,
    [Required]
    [property: JsonRequired]
    IReadOnlyList<RepeatMealDayItemHttpRequest> Items,
    [Required]
    [property: JsonRequired]
    IReadOnlyList<RepeatMealDayVersionHttpRequest> TargetMeals);
