using System.Diagnostics.CodeAnalysis;

namespace FoodDiary.Modules.Users.Contracts.Models;

[ExcludeFromCodeCoverage]
public sealed record GoalsModel(
    double? DailyCalorieTarget,
    double? ProteinTarget,
    double? FatTarget,
    double? CarbTarget,
    double? FiberTarget,
    double? WaterGoal,
    double? DesiredWeightKg,
    double? DesiredWaistCm,
    bool CalorieCyclingEnabled,
    double? MondayCalories,
    double? TuesdayCalories,
    double? WednesdayCalories,
    double? ThursdayCalories,
    double? FridayCalories,
    double? SaturdayCalories,
    double? SundayCalories,
    double? HydrationGoal = null,
    int? StepGoal = null,
    string Revision = "",
    bool ScaleMacrosWithCalories = false);
