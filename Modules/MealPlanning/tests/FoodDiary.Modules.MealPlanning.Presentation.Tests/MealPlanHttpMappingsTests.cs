using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AdoptMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlanById;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlans;

using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;

namespace FoodDiary.Modules.MealPlanning.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class MealPlanHttpMappingsTests {
    [Fact]
    public void Schedule_MapsTheOriginalRevisionToStartAndFinish() {
        var user = Guid.NewGuid();
        var id = Guid.NewGuid();
        string revision = new('a', 64);
        var date = new DateOnly(2028, 3, 1);
        var model = new MealPlanModel(id, "Menu", Description: null, "Balanced", 1, 1600, IsCurated: false, []) {
            StartDate = date,
            ScheduleRevision = revision,
        };
        MealPlanHttpResponse response = model.ToHttpResponse();
        Assert.Equal(revision, response.ScheduleRevision);
        var start = new StartMealPlanHttpRequest(date, revision).ToStartMealPlanCommand(user, id);
        var finish = new FinishMealPlanHttpRequest(revision).ToFinishMealPlanCommand(user, id);
        Assert.Equal(revision, start.ExpectedScheduleRevision);
        Assert.Equal(revision, finish.ExpectedScheduleRevision);
        Assert.Equal(user, finish.UserId);
        Assert.Equal(id, finish.PlanId);
        Assert.Equal(date, start.StartDate);
    }

    [Fact]
    public void ShoppingPreviewAndCreation_BindTheSameOneBasedRange() {
        var user = Guid.NewGuid();
        var id = Guid.NewGuid();
        var preview = user.ToPreviewShoppingListQuery(id, 2, 4);
        var create = user.ToGenerateShoppingListCommand(id, 2, 4);
        Assert.Multiple(
            () => Assert.Equal(id, preview.PlanId),
            () => Assert.Equal(user, preview.UserId),
            () => Assert.Equal(preview.PlanId, create.PlanId),
            () => Assert.Equal(preview.UserId, create.UserId),
            () => Assert.Equal(2, preview.FromDay),
            () => Assert.Equal(4, preview.DayCount),
            () => Assert.Equal(preview.FromDay, create.FromDay),
            () => Assert.Equal(preview.DayCount, create.DayCount));
    }

    [Theory]
    [InlineData(null)]
    [InlineData(true)]
    [InlineData(false)]
    public void ToQuery_MapsUserIdDietTypeAndSource(bool? isCurated) {
        var userId = Guid.NewGuid();

        GetMealPlansQuery query = userId.ToQuery("LowCarb", 2, 25, isCurated);

        Assert.Equal(userId, query.UserId);
        Assert.Equal("LowCarb", query.DietType);
        Assert.Equal(2, query.Page);
        Assert.Equal(25, query.Limit);
        Assert.Equal(isCurated, query.IsCurated);
    }

    [Fact]
    public void ToGetByIdQuery_MapsIds() {
        var userId = Guid.NewGuid();
        var planId = Guid.NewGuid();

        GetMealPlanByIdQuery query = userId.ToGetByIdQuery(planId);

        Assert.Equal(userId, query.UserId);
        Assert.Equal(planId, query.PlanId);
    }

    [Fact]
    public void ToAdoptCommand_MapsIds() {
        var userId = Guid.NewGuid();
        var planId = Guid.NewGuid();

        AdoptMealPlanCommand command = userId.ToAdoptCommand(planId);

        Assert.Equal(userId, command.UserId);
        Assert.Equal(planId, command.PlanId);
    }

    [Fact]
    public void ToGenerateShoppingListCommand_MapsIds() {
        var userId = Guid.NewGuid();
        var planId = Guid.NewGuid();

        var command = userId.ToGenerateShoppingListCommand(planId);

        Assert.Equal(userId, command.UserId);
        Assert.Equal(planId, command.PlanId);
    }

    [Fact]
    public void MealPlanSummaryModelList_ToHttpResponse_MapsAllItems() {
        var models = new List<MealPlanSummaryModel> {
            new(Guid.NewGuid(), "Balanced", "Description", "Balanced", 7, 2200, IsCurated: true, 12) {
                StartDate = new DateOnly(2028, 2, 29),
                ScheduleRevision = new string('b', 64),
            },
            new(Guid.NewGuid(), "Low carb", Description: null, "LowCarb", 5, TargetCaloriesPerDay: null, IsCurated: false, 8),
        };

        IReadOnlyList<MealPlanSummaryHttpResponse> responses = models.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(2, responses.Count),
            () => Assert.Equal(models[0].Id, responses[0].Id),
            () => Assert.Equal("Balanced", responses[0].Name),
            () => Assert.Equal("Description", responses[0].Description),
            () => Assert.Equal("Balanced", responses[0].DietType),
            () => Assert.Equal(7, responses[0].DurationDays),
            () => Assert.Equal(2200, responses[0].TargetCaloriesPerDay),
            () => Assert.True(responses[0].IsCurated),
            () => Assert.Equal(models[0].ScheduleRevision, responses[0].ScheduleRevision),
            () => Assert.Null(responses[1].ScheduleRevision),
            () => Assert.Equal(12, responses[0].TotalRecipes),
            () => Assert.Null(responses[1].TargetCaloriesPerDay));
    }

    [Fact]
    public void MealPlanModel_ToHttpResponse_MapsNestedDaysAndMeals() {
        var mealId = Guid.NewGuid();
        var recipeId = Guid.NewGuid();
        var model = new MealPlanModel(
            Id: Guid.NewGuid(),
            Name: "Plan",
            Description: null,
            DietType: "Balanced",
            DurationDays: 1,
            TargetCaloriesPerDay: 2100,
            IsCurated: true,
            Days: [
                new MealPlanDayModel(
                    Id: Guid.NewGuid(),
                    DayNumber: 1,
                    Meals: [
                        new MealPlanMealModel(
                            Id: mealId,
                            MealType: "Breakfast",
                            RecipeId: recipeId,
                            RecipeName: "Oats",
                            Servings: 2,
                            Calories: 300,
                            Proteins: 20,
                            Fats: 8,
                            Carbs: 40),
                    ]) { HasUnavailableMeals = true },
            ]);

        MealPlanHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(model.Id, response.Id),
            () => Assert.Equal("Plan", response.Name),
            () => Assert.Equal(2100, response.TargetCaloriesPerDay));
        MealPlanDayHttpResponse day = Assert.Single(response.Days);
        Assert.Equal(1, day.DayNumber);
        Assert.True(day.HasUnavailableMeals);
        MealPlanMealHttpResponse meal = Assert.Single(day.Meals);
        Assert.Multiple(
            () => Assert.Equal(mealId, meal.Id),
            () => Assert.Equal(recipeId, meal.RecipeId),
            () => Assert.Equal("Oats", meal.RecipeName),
            () => Assert.Equal(300, meal.Calories),
            () => Assert.Equal(40, meal.Carbs));
    }
}
