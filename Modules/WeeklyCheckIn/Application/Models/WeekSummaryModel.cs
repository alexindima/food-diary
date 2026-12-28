namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record WeekSummaryModel(
    double TotalCalories,
    double AvgDailyCalories,
    double AvgProteins,
    double AvgFats,
    double AvgCarbs,
    int MealsLogged,
    int DaysLogged,
    double? WeightStart,
    double? WeightEnd,
    double? WaistStart,
    double? WaistEnd,
    int TotalHydrationMl,
    int AvgDailyHydrationMl) {
    // The original Avg* fields include all elapsed dates. These averages use each
    // diary's own coverage and distinguish a recorded zero from no observations.
    public double? AvgLoggedCalories { get; init; }
    public double? AvgLoggedProteins { get; init; }
    public double? AvgLoggedFats { get; init; }
    public double? AvgLoggedCarbs { get; init; }
    public int? AvgLoggedHydrationMl { get; init; }
    public int HydrationDaysLogged { get; init; }
    public IReadOnlyList<WeekDayModel> Days { get; init; } = [];
}
