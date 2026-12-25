using System.Text.Json.Serialization;

namespace FoodDiary.Modules.Users.Presentation.Goals.Requests;

public sealed record UpdateGoalsHttpRequest(
    double? DailyCalorieTarget,
    double? ProteinTarget,
    double? FatTarget,
    double? CarbTarget,
    double? FiberTarget,
    double? WaterGoal,
    double? DesiredWeightKg,
    double? DesiredWaistCm,
    bool? CalorieCyclingEnabled = null,
    double? MondayCalories = null,
    double? TuesdayCalories = null,
    double? WednesdayCalories = null,
    double? ThursdayCalories = null,
    double? FridayCalories = null,
    double? SaturdayCalories = null,
    double? SundayCalories = null,
    bool? ScaleMacrosWithCalories = null
) {
    [JsonConstructor]
    public UpdateGoalsHttpRequest() : this(
        DailyCalorieTarget: null, ProteinTarget: null, FatTarget: null, CarbTarget: null, FiberTarget: null,
        WaterGoal: null, DesiredWeightKg: null, DesiredWaistCm: null) {
    }

    public double? DesiredWeightKg {
        get;
        init {
            field = value;
            DesiredWeightSpecified = true;
        }
    } = DesiredWeightKg;

    [JsonIgnore]
    public bool DesiredWeightSpecified { get; private init; } = DesiredWeightKg.HasValue;

    public double? DesiredWaistCm {
        get;
        init {
            field = value;
            DesiredWaistSpecified = true;
        }
    } = DesiredWaistCm;

    [JsonIgnore]
    public bool DesiredWaistSpecified { get; private init; } = DesiredWaistCm.HasValue;
}
