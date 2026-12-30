namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;

public sealed record MealPlanSummaryReadModel(
    Guid Id,
    string Name,
    string? Description,
    string DietType,
    int DurationDays,
    double? TargetCaloriesPerDay,
    bool IsCurated,
    int TotalRecipes) {
    public int TotalProducts { get; init; }
    public Guid? SourcePlanId { get; init; }
    public Guid? SavedPlanId { get; init; }
    public DateOnly? StartDate { get; init; }
    public string? ScheduleRevision { get; init; }
    public string? CoverImageUrl { get; init; }
    public double? AverageCaloriesPerDay { get; init; }
    public int? MealsPerDay { get; init; }
}
