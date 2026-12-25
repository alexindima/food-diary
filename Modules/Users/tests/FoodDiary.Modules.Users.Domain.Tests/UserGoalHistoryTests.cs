using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.ValueObjects;

namespace FoodDiary.Modules.Users.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class UserGoalHistoryTests {
    [Fact]
    public void MacroScaling_ToggleCreatesDatedVersion_AndOmittedEditsKeepRawTargets() {
        var user = User.Create("macro-history@example.com", "hash");
        user.UpdateGoals(new UserGoalUpdate(DailyCalorieTarget: 2000, ProteinTarget: 220, FatTarget: 75,
            CarbTarget: 113, FiberTarget: 13, CalorieCyclingEnabled: true, SundayCalories: 2358));
        Assert.False(user.ScaleMacrosWithCalories);
        string previousRevision = user.GoalsRevision;
        user.UpdateGoals(new UserGoalUpdate(ScaleMacrosWithCalories: true));
        Assert.NotEqual(previousRevision, user.GoalsRevision, StringComparer.Ordinal);
        user.UpdateGoals(waterGoal: 2000);
        user.UpdateDesiredWeight(74);
        Assert.True(user.ScaleMacrosWithCalories);
        Assert.Equal(220, user.ProteinTarget);
        Assert.Equal(2358, user.SundayCalories);
        user.UpdateGoals(new UserGoalUpdate(ScaleMacrosWithCalories: false));
        Assert.False(user.ScaleMacrosWithCalories);
        Assert.Equal([false, false, true, true, false], user.NutritionProfile.GoalHistory
            .OrderBy(item => item.Revision)
            .Select(item => item.ToDailyGoals().ScaleMacrosWithCalories));
    }

    [Fact]
    public void MacroScaling_ActiveScheduleRejectsEmptyOrOverflowingRatio_BeforeAnyMutation() {
        var user = User.Create("macro-validation@example.com", "hash");
        user.UpdateGoals(new UserGoalUpdate(FiberTarget: 30, ScaleMacrosWithCalories: true));
        string previousRevision = user.GoalsRevision;
        Assert.Throws<ArgumentOutOfRangeException>(() => user.UpdateGoals(
            new UserGoalUpdate(WaterGoal: 2300, CalorieCyclingEnabled: true)));
        Assert.Throws<ArgumentOutOfRangeException>(() => user.UpdateGoals(
            new UserGoalUpdate(ProteinTarget: double.MaxValue, CalorieCyclingEnabled: true)));
        Assert.Equal(previousRevision, user.GoalsRevision, StringComparer.Ordinal);
        Assert.False(user.CalorieCyclingEnabled);
        Assert.Null(user.WaterGoal);
        Assert.Null(user.ProteinTarget);

        user.UpdateGoals(new UserGoalUpdate(ProteinTarget: 50, CalorieCyclingEnabled: true));
        Assert.Throws<ArgumentOutOfRangeException>(() => user.UpdateGoals(proteinTarget: 0));
        Assert.Equal(50, user.ProteinTarget);
        user.UpdateGoals(new UserGoalUpdate(ProteinTarget: 0, ScaleMacrosWithCalories: false));
        Assert.Equal(0, user.ProteinTarget);
    }

    [Fact]
    public void GoalChanges_PreserveEarlierNutritionHydrationAndCycling() {
        using IDisposable clock = DomainTime.Override(new FixedTimeProvider(new DateTimeOffset(2026, 10, 1, 12, 0, 0, TimeSpan.Zero)));
        var user = User.Create("goals-history@example.com", "hash");
        user.UpdateGoals(new UserGoalUpdate(DailyCalorieTarget: 3000, ProteinTarget: 150, FatTarget: 90,
            CarbTarget: 350, FiberTarget: 30, WaterGoal: 2000, CalorieCyclingEnabled: true, MondayCalories: 3200));
        user.UpdateActivity(stepGoal: 10000, hydrationGoal: 2400);
        using (DomainTime.Override(new FixedTimeProvider(new DateTimeOffset(2026, 10, 30, 12, 0, 0, TimeSpan.Zero)))) {
            user.UpdateGoals(dailyCalorieTarget: 2500, proteinTarget: 120);
        }

        UserGoalRevision[] history = [.. user.NutritionProfile.GoalHistory.OrderBy(entry => entry.Revision)];
        Assert.True(history.Length == 4, "Goal history must retain each changed nutrition or hydration version.");
        Assert.Null(history[0].ToDailyGoals().EffectiveWaterGoal);
        Assert.Equal(DateOnly.MinValue, history[0].EffectiveFrom);
        Assert.Equal(3000, history[2].DailyCalorieTarget);
        Assert.Equal(150, history[2].ProteinTarget);
        Assert.Equal(2400, history[2].ToDailyGoals().EffectiveWaterGoal);
        Assert.Equal(10000, history[2].StepGoal);
        Assert.Equal(3200, history[2].MondayCalories);
        Assert.Equal(new DateOnly(2026, 10, 30), history[3].EffectiveFrom);
        Assert.Equal(2500, history[3].DailyCalorieTarget);
        Assert.Equal(120, history[3].ProteinTarget);
        Assert.NotEqual(Guid.Empty, history[3].Id.Value);
        Assert.Equal(new DateTime(2026, 10, 30, 12, 0, 0, DateTimeKind.Utc), history[3].RecordedAtUtc);
    }

    [Theory]
    [InlineData("Asia/Tbilisi", 30)]
    [InlineData("America/Los_Angeles", 29)]
    [InlineData("Asia/Kathmandu", 30)]
    public void GoalChanges_UseSavedLocalCalendarDay(string zone, int expectedDay) {
        using IDisposable clock = DomainTime.Override(new FixedTimeProvider(new DateTimeOffset(2026, 10, 29, 22, 0, 0, TimeSpan.Zero)));
        var user = User.Create("local-goals@example.com", "hash");
        user.SetTimeZone(zone);
        user.UpdateGoals(dailyCalorieTarget: 2500);

        Assert.Equal(new DateOnly(2026, 10, expectedDay), user.NutritionProfile.GoalHistory.Last().EffectiveFrom);
    }

    [Fact]
    public void UnchangedOrInvalidGoals_DoNotAppendHistory() {
        var user = User.Create("no-change-goals@example.com", "hash");
        user.UpdateGoals(dailyCalorieTarget: 2500);
        long version = user.NutritionProfile.GoalRevision;
        user.UpdateGoals(dailyCalorieTarget: 2500);
        user.UpdateActivity(hydrationGoal: null);
        user.UpdatePersonalInfo(firstName: "Changed");
        Assert.Equal(version, user.NutritionProfile.GoalRevision);
        user.UpdateDesiredWeight(70);
        Assert.Throws<ArgumentOutOfRangeException>(() => user.UpdateGoals(proteinTarget: -1));

        Assert.Equal(version + 1, user.NutritionProfile.GoalRevision);
        Assert.Equal(2, user.NutritionProfile.GoalHistory.Count);
    }

    [Fact]
    public void WaterGoal_WritesThroughBothInputs_PreservePriorDaysAndPermitExplicitClear() {
        var user = User.Create("water-history@example.test", "hash");
        using (DomainTime.Override(new FixedTimeProvider(new DateTimeOffset(2026, 10, 28, 12, 0, 0, TimeSpan.Zero)))) {
            user.UpdateGoals(waterGoal: 2200);
        }
        using (DomainTime.Override(new FixedTimeProvider(new DateTimeOffset(2026, 10, 29, 12, 0, 0, TimeSpan.Zero)))) {
            user.UpdateActivity(hydrationGoal: 2000);
            Assert.Equal(2000, user.WaterGoal);
            user.UpdateGoals(waterGoal: 2500);
            Assert.Equal(2500, user.HydrationGoal);
            user.UpdateActivity(stepGoal: 9000);
            Assert.Equal(2500, user.NutritionProfile.GetDailyGoals().EffectiveWaterGoal);
        }
        using (DomainTime.Override(new FixedTimeProvider(new DateTimeOffset(2026, 10, 30, 12, 0, 0, TimeSpan.Zero)))) {
            user.UpdateActivity(new UserActivityUpdate(HydrationGoalSpecified: true));
        }
        UserGoalRevision[] finalPerDay = [.. user.NutritionProfile.GoalHistory.OrderBy(item => item.Revision)
            .GroupBy(item => item.EffectiveFrom).Select(group => group.Last())];
        Assert.Equal(2200, finalPerDay[1].ToDailyGoals().EffectiveWaterGoal);
        Assert.Equal(2500, finalPerDay[2].ToDailyGoals().EffectiveWaterGoal);
        Assert.Null(finalPerDay[3].ToDailyGoals().EffectiveWaterGoal);
    }

    [Fact]
    public void BodyGoals_ReplaceAndReactivate_AdvanceRevisionWithoutAddingDailySnapshots() {
        var user = User.Create("body-goals@example.test", "hash");
        user.UpdateDesiredWeight(70);
        string pending = user.GoalsRevision;
        user.StartWeightGoal(70, 80, DateTime.UtcNow.AddDays(-2));
        Assert.NotEqual(pending, user.GoalsRevision, StringComparer.Ordinal);
        string active = user.GoalsRevision;
        user.StartWeightGoal(75, 83, DateTime.UtcNow.AddDays(-1));
        user.StartWeightGoal(70, 81, DateTime.UtcNow);
        Assert.NotEqual(active, user.GoalsRevision, StringComparer.Ordinal);
        Assert.Single(user.NutritionProfile.GoalHistory);
    }

    private sealed class FixedTimeProvider(DateTimeOffset now) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => now;
    }
}
