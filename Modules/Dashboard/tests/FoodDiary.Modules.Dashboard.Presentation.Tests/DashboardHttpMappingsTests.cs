using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Modules.DailyAdvices.Contracts.Models;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Hydration.Contracts.Models;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Tdee.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.Dashboard.Presentation.Mappings;
using FoodDiary.Modules.Dashboard.Presentation.Mappings.Mappings;
using FoodDiary.Modules.Dashboard.Presentation.Requests;
using FoodDiary.Modules.Dashboard.Application.Queries.GetDashboardSnapshot;
using FoodDiary.Modules.Notifications.Contracts.Commands.SendTestEmail;
using FoodDiary.Modules.DailyAdvices.Contracts.Queries.GetDailyAdvice;
using FoodDiary.Modules.Dashboard.Presentation.Contracts.Responses;
using FoodDiary.Modules.Meals.Presentation.Contracts.Responses;

namespace FoodDiary.Modules.Dashboard.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class DashboardHttpMappingsTests {
    [Fact]
    public void GetDashboardSnapshotHttpQuery_ToQuery_MapsAllFields() {
        var userId = Guid.NewGuid();
        var date = new DateTime(2026, 4, 6, 0, 0, 0, DateTimeKind.Utc);
        var httpQuery = new GetDashboardSnapshotHttpQuery(date, 2, 20, "ru", 14, 240, "Asia/Tbilisi");

        GetDashboardSnapshotQuery query = httpQuery.ToQuery(userId);

        Assert.Equal(userId, query.UserId);
        Assert.Equal(date, query.Date);
        Assert.Equal(2, query.Page);
        Assert.Equal(20, query.PageSize);
        Assert.Equal("ru", query.Locale);
        Assert.Equal(14, query.TrendDays);
        Assert.Equal(240, query.TimeZoneOffsetMinutes);
        Assert.Equal("Asia/Tbilisi", query.TimeZoneId);
    }

    [Fact]
    public void GetDailyAdviceHttpQuery_ToQuery_MapsAllFields() {
        var userId = Guid.NewGuid();
        var date = new DateTime(2026, 4, 6, 0, 0, 0, DateTimeKind.Utc);
        var httpQuery = new GetDailyAdviceHttpQuery(date, "en");

        GetDailyAdviceQuery query = httpQuery.ToQuery(userId);

        Assert.Equal(userId, query.UserId);
        Assert.Equal(date, query.Date);
        Assert.Equal("en", query.Locale);
    }

    [Fact]
    public void UserId_ToTestEmailCommand_MapsUserId() {
        var userId = Guid.NewGuid();

        SendTestEmailCommand command = userId.ToTestEmailCommand();

        Assert.Equal(userId, command.UserId);
    }

    [Fact]
    public void DailyAdviceModel_ToHttpResponse_MapsAllFields() {
        var id = Guid.NewGuid();
        var model = new DailyAdviceModel(id, "en", "Drink more water!", "hydration", 3);

        DailyAdviceHttpResponse response = model.ToHttpResponse();

        Assert.Equal(id, response.Id);
        Assert.Equal("en", response.Locale);
        Assert.Equal("Drink more water!", response.Value);
        Assert.Equal("hydration", response.Tag);
        Assert.Equal(3, response.Weight);
    }

    [Fact]
    public void DashboardSnapshotModel_ToHttpResponse_MapsNestedSections() {
        var date = new DateTime(2026, 4, 6, 0, 0, 0, DateTimeKind.Utc);
        DateTime dateTo = date.AddDays(1).AddTicks(-1);
        var cycleId = Guid.NewGuid();
        var bleedingId = Guid.NewGuid();
        var mealId = Guid.NewGuid();
        var meal = new MealModel(
            mealId,
            date,
            "Lunch",
            "Balanced meal",
            ImageUrl: null,
            ImageAssetId: null,
            TotalCalories: 640,
            TotalProteins: 42,
            TotalFats: 18,
            TotalCarbs: 72,
            TotalFiber: 9,
            TotalAlcohol: 0,
            IsNutritionAutoCalculated: true,
            ManualCalories: null,
            ManualProteins: null,
            ManualFats: null,
            ManualCarbs: null,
            ManualFiber: null,
            ManualAlcohol: null,
            PreMealSatietyLevel: 2,
            PostMealSatietyLevel: 7,
            QualityScore: 85,
            QualityGrade: "green",
            IsFavorite: false,
            FavoriteMealId: null,
            Items: [],
            AiSessions: []);
        var model = new DashboardSnapshotModel(
            date,
            dateTo,
            DailyGoal: 2100,
            WeeklyCalorieGoal: 14700,
            new DashboardStatisticsModel(
                TotalCalories: 1850,
                AverageProteins: 120,
                AverageFats: 65,
                AverageCarbs: 180,
                AverageFiber: 25,
                ProteinGoal: 130,
                FatGoal: 70,
                CarbGoal: 200,
                FiberGoal: 30),
            [new DailyCaloriesModel(date, 1850, Proteins: 120, Fats: 65, Carbs: 180, Fiber: 25,
                CalorieGoal: 1960, ProteinGoal: 135, FatGoal: 72, CarbGoal: 230, FiberGoal: null, HasMeals: true, HasIncompleteCaloriesOrMacros: true)],
            new DashboardWeightModel(
                new WeightPointModel(date, 80.5),
                new WeightPointModel(date.AddDays(-1), 81.2),
                DesiredWeightKg: 76),
            new DashboardWaistModel(
                new WaistPointModel(date, 88.3),
                new WaistPointModel(date.AddDays(-1), 89.1),
                DesiredWaistCm: 84),
            new DashboardMealsModel([meal], Total: 1),
            new HydrationDailyModel(date, TotalMl: 1800, GoalMl: 2500),
            new DailyAdviceModel(Guid.NewGuid(), "ru", "Совет", "hydration", 2),
            CurrentFastingSession: null,
            [new WeightEntrySummaryModel(date.AddDays(-7), date, 80.9)],
            [new WaistEntrySummaryModel(date.AddDays(-7), date, 88.8)],
            new DashboardLayoutModel(["stats", "meals"], ["hydration"], SetupHintDismissed: true),
            CaloriesBurned: 420,
            new TdeeInsightModel(
                EstimatedTdee: 2400,
                AdaptiveTdee: 2350,
                Bmr: 1700,
                SuggestedCalorieTarget: 2100,
                CurrentCalorieTarget: 2200,
                WeightTrendPerWeek: -0.2,
                TdeeConfidence.Medium,
                DataDaysUsed: 21,
                GoalAdjustmentHint: "keep"),
            new CycleModel(
                cycleId,
                Guid.NewGuid(),
                CycleTrackingMode.PeriodTracking,
                CycleConfidence.Medium,
                DateOnly.FromDateTime(date.AddDays(-10)),
                AverageCycleLength: 28,
                AveragePeriodLength: 5,
                LutealLength: 14,
                IsRegular: true,
                IsOnboardingComplete: true,
                ShowFertilityEstimates: false,
                DiscreetNotifications: true,
                Notes: "regular",
                [
                    new BleedingEntryModel(
                        bleedingId,
                        cycleId,
                        DateOnly.FromDateTime(date),
                        BleedingType.Bleeding,
                        CycleFlowLevel.Medium,
                        PainImpact: 2,
                        Notes: "day notes"),
                ],
                Symptoms: [],
                Factors: [],
                FertilitySignals: [],
                new CyclePredictionsModel(
                    DateOnly.FromDateTime(date.AddDays(17)),
                    DateOnly.FromDateTime(date.AddDays(19)),
                    OvulationFrom: null,
                    OvulationTo: null,
                    DateOnly.FromDateTime(date.AddDays(13)),
                    DateOnly.FromDateTime(date.AddDays(19)),
                    "Medium",
                    "test",
                    "Limited",
                    "Consistent",
                    3,
                    4,
                    0,
                    ["estimated_from_completed_cycles"],
                    "period-v2.0")));

        var waterEntryId = Guid.NewGuid();
        Assert.Null(model.ToHttpResponse().Comparison);
        var previousDay = DateOnly.FromDateTime(date.AddDays(-1));
        model = model with {
            HydrationHistory = new DashboardHydrationHistoryModel([new DashboardHydrationEntryModel(waterEntryId, date.AddHours(12), 250)], HasMore: true),
            Comparison = new DashboardComparisonModel(
                previousDay, previousDay, [new DashboardComparisonDayModel(previousDay, 0, HasMeals: true, HasIncompleteCaloriesOrMacros: true)], 0, 0, 0, 0,
                new DashboardPeriodMetricsModel(new DashboardPeriodMetricModel(80.5, 2), Waist: null, Hydration: null, Fasting: null),
                new DashboardPeriodMetricsModel(Weight: null, Waist: null, Hydration: null, new DashboardPeriodMetricModel(835, 1))),
        };
        DashboardSnapshotHttpResponse response = model.ToHttpResponse();

        DashboardComparisonHttpResponse comparison = Assert.IsType<DashboardComparisonHttpResponse>(response.Comparison);
        Assert.Equal(previousDay, comparison.PreviousFrom);
        Assert.Equal(previousDay, comparison.PreviousTo);
        Assert.Equal(new DashboardComparisonDayHttpResponse(previousDay, 0, HasMeals: true, HasIncompleteCaloriesOrMacros: true),
            Assert.Single(comparison.Days));
        Assert.Equal(new DashboardPeriodMetricHttpResponse(80.5, 2), comparison.CurrentMetrics.Weight);
        Assert.Null(comparison.CurrentMetrics.Fasting);
        Assert.Null(comparison.PreviousMetrics.Weight);
        Assert.Equal(new DashboardPeriodMetricHttpResponse(835, 1), comparison.PreviousMetrics.Fasting);
        Assert.Equal(model.Date, response.Date);
        Assert.Equal(model.DateTo, response.DateTo);
        Assert.Equal(2100, response.DailyGoal);
        Assert.Equal(1850, response.Statistics.TotalCalories);
        Assert.Single(response.WeeklyCalories);
        DailyCaloriesHttpResponse weeklyPoint = response.WeeklyCalories[0];
        Assert.Multiple(
            () => Assert.True(weeklyPoint.HasIncompleteCaloriesOrMacros),
            () => Assert.Equal(120, weeklyPoint.Proteins),
            () => Assert.Equal(65, weeklyPoint.Fats),
            () => Assert.Equal(180, weeklyPoint.Carbs),
            () => Assert.Equal(25, weeklyPoint.Fiber),
            () => Assert.Equal(1960, weeklyPoint.CalorieGoal),
            () => Assert.Equal(135, weeklyPoint.ProteinGoal),
            () => Assert.Equal(72, weeklyPoint.FatGoal),
            () => Assert.Equal(230, weeklyPoint.CarbGoal),
            () => Assert.Null(weeklyPoint.FiberGoal));
        Assert.Equal(80.5, response.Weight.Latest!.WeightKg);
        Assert.Equal(88.3, response.Waist.Latest!.CircumferenceCm);
        MealHttpResponse mappedMeal = Assert.Single(response.Meals.Items);
        Assert.Multiple(
            () => Assert.Equal(1, response.Meals.Total),
            () => Assert.Equal(mealId, mappedMeal.Id),
            () => Assert.Equal(640, mappedMeal.TotalCalories),
            () => Assert.Equal("Lunch", mappedMeal.MealType));
        Assert.Equal(1800, response.Hydration!.TotalMl);
        Assert.NotNull(response.HydrationHistory);
        Assert.Single(response.HydrationHistory.Entries);
        Assert.Multiple(
            () => Assert.Equal(waterEntryId, response.HydrationHistory.Entries[0].Id),
            () => Assert.Equal(date.AddHours(12), response.HydrationHistory.Entries[0].TimestampUtc),
            () => Assert.Equal(250, response.HydrationHistory.Entries[0].AmountMl),
            () => Assert.True(response.HydrationHistory.HasMore));
        Assert.Equal("Совет", response.Advice!.Value);
        Assert.Single(response.WeightTrend!);
        Assert.Single(response.WaistTrend!);
        Assert.Equal(["stats", "meals"], response.DashboardLayout!.Web);
        Assert.True(response.DashboardLayout.SetupHintDismissed);
        Assert.Equal(420, response.CaloriesBurned);
        Assert.Equal(2400, response.TdeeInsight!.EstimatedTdee);
        Assert.Equal(cycleId, response.CurrentCycle!.Id);
        Assert.Equal(bleedingId, response.CurrentCycle.BleedingEntries.First().Id);
        Assert.Equal(date.AddDays(17), response.CurrentCycle.Predictions!.NextPeriodStartFrom);
    }
}
