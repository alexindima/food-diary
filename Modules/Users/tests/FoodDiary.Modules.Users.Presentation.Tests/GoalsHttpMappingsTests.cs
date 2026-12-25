using System.Text.Json;
using FoodDiary.Modules.Users.Presentation.Requests;
using FoodDiary.Modules.Users.Presentation.Goals.Mappings;
using FoodDiary.Modules.Users.Application.Commands.UpdateGoals;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Application.Queries.GetUserGoals;

using FoodDiary.Modules.Users.Presentation.Goals.Requests;
using FoodDiary.Modules.Users.Presentation.Goals.Responses;

namespace FoodDiary.Modules.Users.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class GoalsHttpMappingsTests {
    [Theory]
    [InlineData("{}", null)]
    [InlineData("""{"scaleMacrosWithCalories":false}""", false)]
    [InlineData("""{"scaleMacrosWithCalories":true}""", true)]
    public void MacroScaling_PreservesOmissionAndExplicitChoice(string json, bool? expected) {
        UpdateGoalsHttpRequest request = JsonSerializer.Deserialize<UpdateGoalsHttpRequest>(json, JsonSerializerOptions.Web)!;
        Assert.Equal(expected, request.ToCommand(Guid.NewGuid(), "1").ScaleMacrosWithCalories);
    }

    [Fact]
    public void BodyTargets_OmissionIsNotAnImplicitClear() {
        JsonSerializerOptions options = JsonSerializerOptions.Web;
        Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<UpdateDesiredWeightHttpRequest>("{}", options));
        Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<UpdateDesiredWaistHttpRequest>("{}", options));
        Assert.Null(JsonSerializer.Deserialize<UpdateDesiredWeightHttpRequest>("""{"desiredWeightKg":null}""", options)!.DesiredWeightKg);
        Assert.Null(JsonSerializer.Deserialize<UpdateDesiredWaistHttpRequest>("""{"desiredWaistCm":null}""", options)!.DesiredWaistCm);
        UpdateGoalsCommand command = JsonSerializer.Deserialize<UpdateGoalsHttpRequest>(
            """{"desiredWeightKg":null}""", options)!.ToCommand(Guid.NewGuid(), "4");
        Assert.True(command.DesiredWeightSpecified);
        Assert.Null(command.DesiredWeightKg);
        Assert.False(command.DesiredWaistSpecified);
        Assert.Equal("4", command.ExpectedRevision);
    }

    [Fact]
    public void ToQuery_MapsUserId() {
        var userId = Guid.NewGuid();

        GetUserGoalsQuery query = userId.ToQuery();

        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public void UpdateGoalsRequest_ToCommand_MapsAllFields() {
        var userId = Guid.NewGuid();
        var request = new UpdateGoalsHttpRequest(2000, 150, 70, 250, 30, 2500, 75, 80,
            CalorieCyclingEnabled: true, MondayCalories: 1800, TuesdayCalories: 1850,
            WednesdayCalories: 1900, ThursdayCalories: 1950, FridayCalories: 2050,
            SaturdayCalories: 2100, SundayCalories: 2150);

        UpdateGoalsCommand command = request.ToCommand(userId, "0");

        Assert.Multiple(
            () => Assert.Equal(userId, command.UserId),
            () => Assert.Equal(2000, command.DailyCalorieTarget),
            () => Assert.Equal(150, command.ProteinTarget),
            () => Assert.Equal(70, command.FatTarget),
            () => Assert.Equal(250, command.CarbTarget),
            () => Assert.Equal(30, command.FiberTarget),
            () => Assert.Equal(2500, command.WaterGoal),
            () => Assert.Equal(75, command.DesiredWeightKg),
            () => Assert.Equal(80, command.DesiredWaistCm),
            () => Assert.True(command.CalorieCyclingEnabled),
            () => Assert.Equal(1800, command.MondayCalories),
            () => Assert.Equal(1850, command.TuesdayCalories),
            () => Assert.Equal(1900, command.WednesdayCalories),
            () => Assert.Equal(1950, command.ThursdayCalories),
            () => Assert.Equal(2050, command.FridayCalories),
            () => Assert.Equal(2100, command.SaturdayCalories),
            () => Assert.Equal(2150, command.SundayCalories));
    }

    [Fact]
    public void GoalsModel_ToHttpResponse_MapsAllFields() {
        var model = new GoalsModel(2000, 150, 70, 250, 30, 2500, 75, 80,
            CalorieCyclingEnabled: true, MondayCalories: 1800, TuesdayCalories: 1850,
            WednesdayCalories: 1900, ThursdayCalories: 1950, FridayCalories: 2050,
            SaturdayCalories: 2100, SundayCalories: 2150, ScaleMacrosWithCalories: true);

        GoalsHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(2000, response.DailyCalorieTarget),
            () => Assert.Equal(150, response.ProteinTarget),
            () => Assert.Equal(70, response.FatTarget),
            () => Assert.Equal(250, response.CarbTarget),
            () => Assert.Equal(30, response.FiberTarget),
            () => Assert.Equal(2500, response.WaterGoal),
            () => Assert.Equal(75, response.DesiredWeightKg),
            () => Assert.Equal(80, response.DesiredWaistCm),
            () => Assert.True(response.CalorieCyclingEnabled),
            () => Assert.True(response.ScaleMacrosWithCalories),
            () => Assert.Equal(1800, response.MondayCalories),
            () => Assert.Equal(1850, response.TuesdayCalories),
            () => Assert.Equal(1900, response.WednesdayCalories),
            () => Assert.Equal(1950, response.ThursdayCalories),
            () => Assert.Equal(2050, response.FridayCalories),
            () => Assert.Equal(2100, response.SaturdayCalories),
            () => Assert.Equal(2150, response.SundayCalories));
    }

    [Fact]
    public void GoalsModel_ToHttpResponse_WithNullValues() {
        var model = new GoalsModel(DailyCalorieTarget: null, ProteinTarget: null, FatTarget: null, CarbTarget: null, FiberTarget: null, WaterGoal: null, DesiredWeightKg: null, DesiredWaistCm: null,
        CalorieCyclingEnabled: false, MondayCalories: null, TuesdayCalories: null, WednesdayCalories: null, ThursdayCalories: null, FridayCalories: null, SaturdayCalories: null, SundayCalories: null);

        GoalsHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Null(response.DailyCalorieTarget),
            () => Assert.False(response.CalorieCyclingEnabled),
            () => Assert.False(response.ScaleMacrosWithCalories),
            () => Assert.Null(response.MondayCalories));
    }
}
