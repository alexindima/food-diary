using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Users.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class UserGoalTimelineTests {
    [Theory]
    [InlineData(false, 0d, 2258d, 0d, null)]
    [InlineData(false, 2007d, 0d, 2007d, 2007d)]
    [InlineData(true, 0d, null, 0d, null)]
    [InlineData(true, null, null, null, null)]
    [InlineData(true, 2007d, null, 2007d, 2007d)]
    [InlineData(true, 0d, 2258d, 2258d, 2258d)]
    [InlineData(true, 0d, 0d, 0d, 0d)]
    [InlineData(true, 2007d, 0d, 0d, 0d)]
    public void ReportTarget_OnlyTreatsZeroAsMissingWhenItComesFromTheBase(
        bool cycling, double? daily, double? dayOverride, double? calculated, double? reported) {
        var day = new DateOnly(2026, 12, 24);
        var schedule = new UserCalorieSchedule(daily, cycling, MondayCalories: null, TuesdayCalories: null,
            WednesdayCalories: null, ThursdayCalories: dayOverride, FridayCalories: null, SaturdayCalories: null, SundayCalories: null);

        Assert.Multiple(
            () => Assert.Equal(reported, schedule.GetReportTargetForDate(day)),
            () => Assert.Equal(calculated, schedule.GetTargetForDate(day.ToDateTime(TimeOnly.MinValue))));
    }

    [Fact]
    public void Timeline_ScalesOnlyTheSelectedRevision_WithoutChangingTheStoredGramTargets() {
        var schedule = new UserCalorieSchedule(2000, CalorieCyclingEnabled: true, MondayCalories: 0, TuesdayCalories: null,
            WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: 2358);
        var original = new UserDailyGoals(schedule, 220, 75, 113, 13, 4108, HydrationGoal: null, StepGoal: null);
        UserDailyGoals scaled = original with { ScaleMacrosWithCalories = true };
        var sunday = new DateOnly(2026, 10, 4);
        var history = new UserGoalTimeline([new(1, DateOnly.MinValue, original), new(2, sunday, scaled)]);

        Assert.Same(original, history.GetGoalsForDate(sunday.AddDays(-7)));
        Assert.Equal(scaled with { ProteinTarget = 258.48, FatTarget = 88.12, CarbTarget = 132.76 }, history.GetGoalsForDate(sunday));
        Assert.Equal(scaled with { ProteinTarget = 0, FatTarget = 0, CarbTarget = 0 }, history.GetGoalsForDate(sunday.AddDays(1)));
        Assert.Equal(scaled with { ProteinTarget = 219.23, FatTarget = 74.74, CarbTarget = 112.61 }, history.GetGoalsForDate(sunday.AddDays(2)));
        Assert.Equal(220, scaled.ProteinTarget);
    }

    [Fact]
    public void DailyGoals_DisabledPlanOrMissingBasis_LeavesStoredTargetsAlone() {
        var date = new DateOnly(2026, 10, 4);
        var plan = new UserCalorieSchedule(2200, CalorieCyclingEnabled: true, MondayCalories: null, TuesdayCalories: null,
            WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: 2100);
        var disabled = new UserCalorieSchedule(2200, CalorieCyclingEnabled: false, MondayCalories: null, TuesdayCalories: null,
            WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: 2100);
        var empty = new UserDailyGoals(plan, ProteinTarget: null, 0, 0, 13, WaterGoal: null, HydrationGoal: null, StepGoal: null, ScaleMacrosWithCalories: true);
        UserDailyGoals overflow = empty with { ProteinTarget = double.MaxValue };
        UserDailyGoals fixedGoals = empty with { ProteinTarget = 80, CalorieSchedule = disabled };
        Assert.Same(empty, empty.ForDate(date));
        Assert.Same(overflow, overflow.ForDate(date));
        Assert.Same(fixedGoals, fixedGoals.ForDate(date));
    }

    [Fact]
    public void Timeline_UsesLastApplicableRevision_IncludingSameDayAndTimeZoneChanges() {
        var original = new UserDailyGoals(new UserCalorieSchedule(3000, CalorieCyclingEnabled: false, MondayCalories: null,
            TuesdayCalories: null, WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: null),
            150, 90, 350, 30, WaterGoal: null, HydrationGoal: null, StepGoal: null);
        UserDailyGoals updated = original with { ProteinTarget = 120 };
        UserDailyGoals last = updated with { HydrationGoal = 2400 };
        var timeline = new UserGoalTimeline([
            new UserGoalVersion(3, new DateOnly(2026, 10, 30), last),
            new UserGoalVersion(0, DateOnly.MinValue, original),
            new UserGoalVersion(2, new DateOnly(2026, 10, 30), updated),
        ]);

        Assert.Same(original, timeline.GetGoalsForDate(new DateOnly(2026, 10, 29)));
        Assert.Same(last, timeline.GetGoalsForDate(new DateOnly(2026, 10, 30)));
        Assert.Same(last, timeline.GetGoalsForDate(new DateOnly(2026, 11, 1)));
        var afterZoneChange = new UserGoalTimeline([.. timeline.Versions,
            new UserGoalVersion(4, new DateOnly(2026, 10, 29), updated)]);
        Assert.Same(updated, afterZoneChange.GetGoalsForDate(new DateOnly(2026, 10, 30)));
    }
}
