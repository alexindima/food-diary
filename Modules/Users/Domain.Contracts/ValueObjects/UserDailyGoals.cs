namespace FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

public sealed record UserDailyGoals(
    UserCalorieSchedule CalorieSchedule,
    double? ProteinTarget,
    double? FatTarget,
    double? CarbTarget,
    double? FiberTarget,
    double? WaterGoal,
    double? HydrationGoal,
    int? StepGoal,
    bool ScaleMacrosWithCalories = false) {
    public double? EffectiveWaterGoal => HydrationGoal ?? WaterGoal;

    public static double GetMacroCalories(double? protein, double? fat, double? carbs) =>
        ((protein ?? 0) * 4) + ((fat ?? 0) * 9) + ((carbs ?? 0) * 4);

    public UserDailyGoals ForDate(DateOnly date) {
        if (!ScaleMacrosWithCalories || !CalorieSchedule.CalorieCyclingEnabled) {
            return this;
        }

        double? target = CalorieSchedule.GetTargetForDate(date.ToDateTime(TimeOnly.MinValue));
        double energy = GetMacroCalories(ProteinTarget, FatTarget, CarbTarget);
        if (target is null || !double.IsFinite(energy) || energy <= 0) {
            return this;
        }

        // Preserve the stored gram proportions even when they do not add up to the base calorie goal.
        double? Scale(double? grams) => grams is null ? null : Math.Round(grams.Value / energy * target.Value, 2, MidpointRounding.AwayFromZero);
        return this with {
            ProteinTarget = Scale(ProteinTarget),
            FatTarget = Scale(FatTarget),
            CarbTarget = Scale(CarbTarget),
        };
    }
}
