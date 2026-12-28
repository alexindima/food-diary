namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;

public sealed record WeekSummaryHttpResponse(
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
    public double? AvgLoggedCalories { get; init; }
    public double? AvgLoggedProteins { get; init; }
    public double? AvgLoggedFats { get; init; }
    public double? AvgLoggedCarbs { get; init; }
    public int? AvgLoggedHydrationMl { get; init; }
    public int HydrationDaysLogged { get; init; }
    public IReadOnlyList<WeekDayHttpResponse> Days { get; init; } = [];
}
