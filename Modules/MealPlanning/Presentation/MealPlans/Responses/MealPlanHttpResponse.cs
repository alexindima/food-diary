using System.Text.Json.Serialization;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;

public sealed record MealPlanHttpResponse(
    Guid Id,
    string Name,
    string? Description,
    string DietType,
    int DurationDays,
    double? TargetCaloriesPerDay,
    bool IsCurated,
    IReadOnlyList<MealPlanDayHttpResponse> Days) {
    public Guid? SourcePlanId { get; init; }
    public Guid? SavedPlanId { get; init; }
    public DateOnly? StartDate { get; init; }
    public string? CoverImageUrl { get; init; }
    public double? AverageCaloriesPerDay { get; init; }
    public bool IsActive => StartDate.HasValue;
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? ScheduleRevision { get; init; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public string? Revision { get; init; }
}
