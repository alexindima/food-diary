namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;

public sealed record MealPlanModel(
    Guid Id,
    string Name,
    string? Description,
    string DietType,
    int DurationDays,
    double? TargetCaloriesPerDay,
    bool IsCurated,
    IReadOnlyList<MealPlanDayModel> Days) {
    public Guid? SourcePlanId { get; init; }
    public Guid? SavedPlanId { get; init; }
    public DateOnly? StartDate { get; init; }
    public string? ScheduleRevision { get; init; }
    public string? CoverImageUrl { get; init; }
    public double? AverageCaloriesPerDay { get; init; }
    public string? Revision { get; init; }
}
