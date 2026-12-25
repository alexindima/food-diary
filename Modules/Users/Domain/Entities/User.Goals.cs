using System.Globalization;
using DesiredWaistValueObject = FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.DesiredWaistCm;
using DesiredWeightValueObject = FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.DesiredWeightKg;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Users.Domain.Entities;

public sealed partial class User {
    public string GoalsRevision => NutritionProfile.GoalRevision.ToString(CultureInfo.InvariantCulture);

    public void UpdateAiTokenLimits(UserAiTokenLimitUpdate update) {
        EnsureNotDeleted();
        if (ApplyAiTokenLimitChanges(update)) {
            SetModified();
        }
    }

    public void UpdateGoals(
        double? dailyCalorieTarget = null,
        double? proteinTarget = null,
        double? fatTarget = null,
        double? carbTarget = null,
        double? fiberTarget = null,
        double? waterGoal = null,
        double? desiredWeight = null,
        double? desiredWaist = null) {
        UpdateGoalsCore(new UserGoalUpdate(
            DailyCalorieTarget: dailyCalorieTarget,
            ProteinTarget: proteinTarget,
            FatTarget: fatTarget,
            CarbTarget: carbTarget,
            FiberTarget: fiberTarget,
            WaterGoal: waterGoal), desiredWeight, desiredWaist);
    }

    public void UpdateGoals(UserGoalUpdate update) {
        UpdateGoalsCore(update, update.DesiredWeightKg?.Value, update.DesiredWaistCm?.Value);
    }

    private void UpdateGoalsCore(UserGoalUpdate update, double? desiredWeight, double? desiredWaist) {
        EnsureNotDeleted();
        UserNutritionGoals updatedGoals = GetNutritionGoals().With(
            dailyCalorieTarget: update.DailyCalorieTarget,
            proteinTarget: update.ProteinTarget,
            fatTarget: update.FatTarget,
            carbTarget: update.CarbTarget,
            fiberTarget: update.FiberTarget,
            waterGoal: update.WaterGoal);

        EnsureDesiredWeight(desiredWeight, nameof(update.DesiredWeightKg));
        EnsureDesiredWaist(desiredWaist, nameof(update.DesiredWaistCm));
        EnsureDayCalorieTarget(update.MondayCalories, nameof(update.MondayCalories));
        EnsureDayCalorieTarget(update.TuesdayCalories, nameof(update.TuesdayCalories));
        EnsureDayCalorieTarget(update.WednesdayCalories, nameof(update.WednesdayCalories));
        EnsureDayCalorieTarget(update.ThursdayCalories, nameof(update.ThursdayCalories));
        EnsureDayCalorieTarget(update.FridayCalories, nameof(update.FridayCalories));
        EnsureDayCalorieTarget(update.SaturdayCalories, nameof(update.SaturdayCalories));
        EnsureDayCalorieTarget(update.SundayCalories, nameof(update.SundayCalories));

        UserGoalState state = new(
            DailyCalorieTarget: updatedGoals.DailyCalorieTarget,
            ProteinTarget: updatedGoals.ProteinTarget,
            FatTarget: updatedGoals.FatTarget,
            CarbTarget: updatedGoals.CarbTarget,
            FiberTarget: updatedGoals.FiberTarget,
            WaterGoal: updatedGoals.WaterGoal,
            DesiredWeightKg: desiredWeight ?? DesiredWeightKg,
            DesiredWaistCm: desiredWaist ?? DesiredWaistCm,
            CalorieCyclingEnabled: update.CalorieCyclingEnabled ?? CalorieCyclingEnabled,
            MondayCalories: update.MondayCalories ?? MondayCalories,
            TuesdayCalories: update.TuesdayCalories ?? TuesdayCalories,
            WednesdayCalories: update.WednesdayCalories ?? WednesdayCalories,
            ThursdayCalories: update.ThursdayCalories ?? ThursdayCalories,
            FridayCalories: update.FridayCalories ?? FridayCalories,
            SaturdayCalories: update.SaturdayCalories ?? SaturdayCalories,
            SundayCalories: update.SundayCalories ?? SundayCalories,
            ScaleMacrosWithCalories: update.ScaleMacrosWithCalories ?? ScaleMacrosWithCalories);

        UserDailyGoals previousGoals = NutritionProfile.GetDailyGoals();
        ApplyGoalState(state);
        if (update.WaterGoal.HasValue && HydrationGoal.HasValue) {
            // Older profiles can have a second water value. Keep that alias aligned on every new write.
            HydrationGoal = WaterGoal;
        }
        RecordGoalChanges(previousGoals);

        NutritionProfile.Touch();
    }

    public void UpdateAiTokenLimits(long? inputLimit, long? outputLimit) {
        EnsureNotDeleted();
        if (ApplyAiTokenLimitChanges(new UserAiTokenLimitUpdate(inputLimit, outputLimit))) {
            SetModified();
        }
    }

    public MeasuredWeightKg? ResolveWeightForGoal(double? latestMeasurementKg) {
        double? value = latestMeasurementKg ?? WeightKg
            ?? _weightGoals.SingleOrDefault(goal => goal.Status == WeightGoalStatus.Active)?.StartWeightKg;
        return value.HasValue ? MeasuredWeightKg.FromGoalValue(value.Value) : null;
    }

    public bool InitializePendingBodyGoals(MeasuredWeightKg? weight, MeasuredWaistCm? waist, DateTime startedAtUtc) {
        bool changed = false;
        if (weight is not null && DesiredWeightKg is { } weightTarget &&
            !_weightGoals.Any(goal => goal.Status == WeightGoalStatus.Active)) {
            StartWeightGoalWithMeasurements(DesiredWeightValueObject.Create(weightTarget), weight, startedAtUtc);
            changed = true;
        }
        if (waist is not null && DesiredWaistCm is { } waistTarget &&
            !_waistGoals.Any(goal => goal.Status == WaistGoalStatus.Active)) {
            StartWaistGoalWithMeasurements(DesiredWaistValueObject.Create(waistTarget), waist, startedAtUtc);
            changed = true;
        }
        return changed;
    }

    public void UpdateDesiredWeight(double? desiredWeight) {
        EnsureNotDeleted();
        EnsureDesiredWeight(desiredWeight, nameof(desiredWeight));
        ApplyGoalState(GetGoalState() with { DesiredWeightKg = desiredWeight });
        NutritionProfile.Touch();
    }

    public WeightGoal StartWeightGoal(double targetWeight, double startWeight, DateTime startedAtUtc) {
        EnsureNotDeleted();
        var goal = WeightGoal.Start(Id, targetWeight, startWeight, startedAtUtc);
        return AttachWeightGoal(goal, startWeight);
    }

    public WeightGoal StartWeightGoalWithMeasurements(DesiredWeightKg targetWeight, MeasuredWeightKg startWeight, DateTime startedAtUtc) {
        EnsureNotDeleted();
        ArgumentNullException.ThrowIfNull(targetWeight);
        ArgumentNullException.ThrowIfNull(startWeight);
        var goal = WeightGoal.StartWithMeasurements(Id, targetWeight, startWeight, startedAtUtc);
        return AttachWeightGoal(goal, startWeight.Value);
    }

    private WeightGoal AttachWeightGoal(WeightGoal goal, double startWeight) {
        WeightGoal? activeGoal = _weightGoals.SingleOrDefault(candidate => candidate.Status == WeightGoalStatus.Active);
        activeGoal?.Replace(goal.StartedAtUtc, startWeight);
        if (DesiredWeightKg == goal.TargetWeightKg) {
            // Activating a pending target changes its identity even when the number stays the same.
            NutritionProfile.AdvanceGoalRevision();
        }
        _weightGoals.Add(goal);
        UpdateDesiredWeight(goal.TargetWeightKg);
        return goal;
    }

    public void CancelWeightGoal(DateTime endedAtUtc, double endWeight) {
        EnsureNotDeleted();
        WeightGoal? activeGoal = _weightGoals.SingleOrDefault(goal => goal.Status == WeightGoalStatus.Active);
        activeGoal?.Cancel(endedAtUtc, endWeight);
        UpdateDesiredWeight(desiredWeight: null);
    }

    public void CancelWeightGoalWithMeasurement(DateTime endedAtUtc, MeasuredWeightKg? endWeight) {
        EnsureNotDeleted();
        WeightGoal? activeGoal = _weightGoals.SingleOrDefault(goal => goal.Status == WeightGoalStatus.Active);
        if (activeGoal is not null) {
            ArgumentNullException.ThrowIfNull(endWeight);
            activeGoal.CancelWithMeasurement(endedAtUtc, endWeight);
        }
        UpdateDesiredWeight(desiredWeight: null);
    }

    public void UpdateDesiredWaist(double? desiredWaist) {
        EnsureNotDeleted();
        EnsureDesiredWaist(desiredWaist, nameof(desiredWaist));
        ApplyGoalState(GetGoalState() with { DesiredWaistCm = desiredWaist });
        NutritionProfile.Touch();
    }

    public WaistGoal StartWaistGoal(double targetWaist, double startWaist, DateTime startedAtUtc) {
        EnsureNotDeleted();
        var goal = WaistGoal.Start(Id, targetWaist, startWaist, startedAtUtc);
        return AttachWaistGoal(goal, startWaist);
    }

    public WaistGoal StartWaistGoalWithMeasurements(DesiredWaistCm targetWaist, MeasuredWaistCm startWaist, DateTime startedAtUtc) {
        EnsureNotDeleted();
        ArgumentNullException.ThrowIfNull(targetWaist);
        ArgumentNullException.ThrowIfNull(startWaist);
        var goal = WaistGoal.StartWithMeasurements(Id, targetWaist, startWaist, startedAtUtc);
        return AttachWaistGoal(goal, startWaist.Value);
    }

    private WaistGoal AttachWaistGoal(WaistGoal goal, double startWaist) {
        WaistGoal? activeGoal = _waistGoals.SingleOrDefault(candidate => candidate.Status == WaistGoalStatus.Active);
        activeGoal?.Replace(goal.StartedAtUtc, startWaist);
        if (DesiredWaistCm == goal.TargetWaistCm) {
            NutritionProfile.AdvanceGoalRevision();
        }
        _waistGoals.Add(goal);
        UpdateDesiredWaist(goal.TargetWaistCm);
        return goal;
    }

    public void CancelWaistGoal(DateTime endedAtUtc, double endWaist) {
        EnsureNotDeleted();
        WaistGoal? activeGoal = _waistGoals.SingleOrDefault(goal => goal.Status == WaistGoalStatus.Active);
        activeGoal?.Cancel(endedAtUtc, endWaist);
        UpdateDesiredWaist(desiredWaist: null);
    }

    public void CancelWaistGoalWithMeasurement(DateTime endedAtUtc, MeasuredWaistCm? endWaist) {
        EnsureNotDeleted();
        WaistGoal? activeGoal = _waistGoals.SingleOrDefault(goal => goal.Status == WaistGoalStatus.Active);
        if (activeGoal is not null) {
            ArgumentNullException.ThrowIfNull(endWaist);
            activeGoal.CancelWithMeasurement(endedAtUtc, endWaist);
        }
        UpdateDesiredWaist(desiredWaist: null);
    }

    private bool ApplyAiTokenLimitChanges(UserAiTokenLimitUpdate update) {
        UserAiQuotaState currentState = GetAiQuotaState();
        UserAiQuotaState nextState = currentState.WithLimits(update.InputLimit, update.OutputLimit);
        if (nextState == currentState) {
            return false;
        }

        ApplyAiQuotaState(nextState);
        return true;
    }

    private void RecordGoalChanges(UserDailyGoals previousGoals) {
        if (previousGoals == NutritionProfile.GetDailyGoals()) {
            return;
        }
        var zone = TimeZoneInfo.FindSystemTimeZoneById(TimeZoneId ?? "UTC");
        var effectiveFrom = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeFromUtc(DomainTime.UtcNow, zone));
        NutritionProfile.RecordGoals(effectiveFrom);
    }
}
