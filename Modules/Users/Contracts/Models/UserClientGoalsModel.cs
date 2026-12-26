using System.Diagnostics.CodeAnalysis;

namespace FoodDiary.Modules.Users.Contracts.Models;

[ExcludeFromCodeCoverage]
public sealed record UserClientGoalsModel(
    double? DailyCalorieTarget,
    double? ProteinTarget,
    double? FatTarget,
    double? CarbTarget,
    double? FiberTarget,
    double? WaterGoal,
    double? HydrationGoal,
    double? DesiredWeightKg,
    double? DesiredWaistCm,
    int? StepGoal);
