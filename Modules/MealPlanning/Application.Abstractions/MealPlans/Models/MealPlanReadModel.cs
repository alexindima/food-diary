namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;

public sealed record MealPlanReadModel(
    Guid Id,
    Guid? UserId,
    string Name,
    string? Description,
    string DietType,
    int DurationDays,
    double? TargetCaloriesPerDay,
    bool IsCurated,
    IReadOnlyList<MealPlanDayReadModel> Days) {
    public Guid? SourcePlanId { get; init; }
    public Guid? SavedPlanId { get; init; }
    public DateOnly? StartDate { get; init; }
    public string? ScheduleRevision { get; init; }
    public string? CatalogRevision { get; init; }
}
