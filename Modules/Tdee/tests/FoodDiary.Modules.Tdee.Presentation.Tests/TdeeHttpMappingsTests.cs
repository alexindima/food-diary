using FoodDiary.Modules.Tdee.Presentation.Mappings.Mappings;
using FoodDiary.Modules.Tdee.Presentation.Mappings;
using FoodDiary.Modules.Tdee.Contracts.Models;
using FoodDiary.Modules.Tdee.Contracts.Queries.GetTdeeInsight;

using FoodDiary.Modules.Tdee.Presentation.Contracts.Responses;

namespace FoodDiary.Modules.Tdee.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class TdeeHttpMappingsTests {
    [Fact]
    public void ToTdeeQuery_MapsUserId() {
        var userId = Guid.NewGuid();

        GetTdeeInsightQuery query = userId.ToTdeeQuery();

        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public void TdeeInsightModel_ToHttpResponse_MapsAllFields() {
        var tracking = new TdeeTrackingModel(new DateOnly(2026, 3, 29), [true, false, true], [0, 2, 1], 14, 3, 14);
        var model = new TdeeInsightModel(2200, 2150, 1600, 1800, 2000, -0.3, TdeeConfidence.High, 28, "Reduce by 200 kcal", Tracking: tracking);

        TdeeInsightHttpResponse response = model.ToHttpResponse();

        TdeeTrackingHttpResponse mapped = Assert.IsType<TdeeTrackingHttpResponse>(response.Tracking);
        Assert.Equal(tracking.EndDate, mapped.EndDate);
        Assert.Equal(tracking.NutritionDays, mapped.NutritionDays);
        Assert.Equal(tracking.WeightCounts, mapped.WeightCounts);
        Assert.Equal(tracking.RequiredNutritionDays, mapped.RequiredNutritionDays);
        Assert.Equal(tracking.RequiredWeightEntries, mapped.RequiredWeightEntries);
        Assert.Equal(tracking.RequiredWeightSpanDays, mapped.RequiredWeightSpanDays);
        Assert.Multiple(
            () => Assert.Equal(2200, response.EstimatedTdee),
            () => Assert.Equal(2150, response.AdaptiveTdee),
            () => Assert.Equal(1600, response.Bmr),
            () => Assert.Equal(1800, response.SuggestedCalorieTarget),
            () => Assert.Equal(2000, response.CurrentCalorieTarget),
            () => Assert.Equal(-0.3, response.WeightTrendPerWeek),
            () => Assert.Equal("high", response.Confidence),
            () => Assert.Equal(28, response.DataDaysUsed),
            () => Assert.Equal("Reduce by 200 kcal", response.GoalAdjustmentHint));
    }

    [Fact]
    public void TdeeInsightModel_ToHttpResponse_WithNullValues() {
        var model = new TdeeInsightModel(EstimatedTdee: null, AdaptiveTdee: null, Bmr: null, SuggestedCalorieTarget: null, CurrentCalorieTarget: null, WeightTrendPerWeek: null, TdeeConfidence.None, 0, GoalAdjustmentHint: null);

        TdeeInsightHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Null(response.EstimatedTdee),
            () => Assert.Null(response.Bmr),
            () => Assert.Equal("none", response.Confidence),
            () => Assert.Null(response.Tracking),
            () => Assert.Null(response.GoalAdjustmentHint));
    }
}
