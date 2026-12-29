using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Domain.Tests;

[ExcludeFromCodeCoverage]
public class MealPlanInvariantTests {
    [Fact]
    public void AssignRecipe_FillsDay31OnlyOnPersonalCopyAndRejectsBlindReplacement() {
        var source = MealPlan.CreateCurated("Monthly", description: null, DietType.Balanced, 31, targetCaloriesPerDay: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Soup", 1, []);
        var day = PlanDayNumber.FromIndex(31);
        var count = PlannedServings.FromCount(100);
        Assert.Throws<InvalidOperationException>(() => source.AssignRecipe(day, MealType.Lunch, recipe, count, replace: false));
        MealPlan copy = source.Adopt(UserId.New());
        Assert.Throws<InvalidOperationException>(() => copy.AssignRecipe(day, MealType.Lunch, recipe, count, replace: true));
        Assert.Empty(copy.Days);
        copy.AssignRecipe(day, MealType.Lunch, recipe, count, replace: false);
        Assert.Throws<InvalidOperationException>(() => copy.AssignRecipe(day, MealType.Lunch, recipe, count, replace: false));
        MealPlanDay last = Assert.Single(copy.Days);
        Assert.Equal(31, last.DayNumber);
        Assert.Equal(100, Assert.Single(last.Meals).Servings);
        Assert.NotNull(copy.ModifiedOnUtc);
        Assert.Null(copy.StartDate);
        Assert.Empty(source.Days);
    }

    [Fact]
    public void CreateCurated_WithBlankName_Throws() {
        Assert.Throws<ArgumentException>(() =>
            MealPlan.CreateCurated("   ", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null));
    }

    [Fact]
    public void CreateCurated_WithTooLongName_Throws() {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            MealPlan.CreateCurated(new string('n', 257), description: null, DietType.Balanced, 7, targetCaloriesPerDay: null));
    }

    [Fact]
    public void CreateCurated_WithTooLongDescription_Throws() {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            MealPlan.CreateCurated("Plan", new string('d', 2049), DietType.Balanced, 7, targetCaloriesPerDay: null));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(32)]
    public void CreateCurated_WithInvalidDuration_Throws(int duration) {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, duration, targetCaloriesPerDay: null));
    }

    [Fact]
    public void CreateCurated_NormalizesNameAndDescription() {
        var plan = MealPlan.CreateCurated("  Weekly Plan  ", "  Healthy eating  ", DietType.Balanced, 7, 2000);

        Assert.Multiple(
            () => Assert.Equal("Weekly Plan", plan.Name),
            () => Assert.Equal("Healthy eating", plan.Description),
            () => Assert.True(plan.IsCurated),
            () => Assert.Null(plan.UserId),
            () => Assert.Equal(7, plan.DurationDays),
            () => Assert.Equal(2000, plan.TargetCaloriesPerDay));
    }

    [Fact]
    public void CreateCurated_WithWhitespaceDescription_SetsNull() {
        var plan = MealPlan.CreateCurated("Plan", "   ", DietType.Balanced, 7, targetCaloriesPerDay: null);

        Assert.Null(plan.Description);
    }

    [Fact]
    public void CreateForUser_WithEmptyUserId_Throws() {
        Assert.Throws<ArgumentException>(() =>
            MealPlan.CreateForUser(UserId.Empty, "Plan", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null));
    }

    [Fact]
    public void CreateForUser_SetsUserIdAndNotCurated() {
        var userId = UserId.New();
        var plan = MealPlan.CreateForUser(userId, "My Plan", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);

        Assert.Equal(userId, plan.UserId);
        Assert.False(plan.IsCurated);
    }

    [Fact]
    public void AddDay_ReturnsDayWithCorrectNumber() {
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);

        MealPlanDay day = plan.AddDay(1);

        Assert.Multiple(
            () => Assert.Equal(1, day.DayNumber),
            () => Assert.Single(plan.Days),
            () => Assert.NotNull(plan.ModifiedOnUtc));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(32)]
    public void AddDay_WithInvalidDayNumber_Throws(int dayNumber) {
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);

        Assert.Throws<ArgumentOutOfRangeException>(() => plan.AddDay(dayNumber));
    }

    [Fact]
    public void AddDay_WithDuplicateDayNumber_Throws() {
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        plan.AddDay(1);

        Assert.Throws<InvalidOperationException>(() => plan.AddDay(1));
    }

    [Fact]
    public void AddDay_MealPlanDay_AddMeal_WithZeroServings_Throws() {
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        MealPlanDay day = plan.AddDay(1);

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            day.AddMeal(MealType.Breakfast, RecipeId.New(), servings: 0));
    }

    [Fact]
    public void AddDay_MealPlanDay_AddMeal_WithNegativeServings_Throws() {
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        MealPlanDay day = plan.AddDay(1);

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            day.AddMeal(MealType.Breakfast, RecipeId.New(), servings: -1));
    }

    [Fact]
    public void AddDay_MealPlanDay_AddMeal_Succeeds() {
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        MealPlanDay day = plan.AddDay(1);
        var recipeId = RecipeId.New();

        MealPlanMeal meal = day.AddMeal(MealType.Lunch, recipeId, 2);

        Assert.Multiple(
            () => Assert.Equal(MealType.Lunch, meal.MealType),
            () => Assert.Equal(recipeId, meal.RecipeId),
            () => Assert.Equal(2, meal.Servings),
            () => Assert.NotNull(day.ModifiedOnUtc));
        Assert.Single(day.Meals);
    }

    [Fact]
    public void Adopt_WithEmptyUserId_Throws() {
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);

        Assert.Throws<ArgumentException>(() => plan.Adopt(UserId.Empty));
    }

    [Fact]
    public void Adopt_CopiesDaysAndOnlyMealsWithVisibleRecipes() {
        var plan = MealPlan.CreateCurated("Plan", "Desc", DietType.LowCarb, 3, 1800);
        MealPlanDay day1 = plan.AddDay(1);
        var breakfast = new MealPlanRecipeSnapshot(RecipeId.New(), "Breakfast", 1, []);
        var lunch = new MealPlanRecipeSnapshot(RecipeId.New(), "Lunch", 1, []);
        day1.AddMeal(MealType.Breakfast, breakfast.Id, 1).SetRecipeSnapshot(breakfast);
        day1.AddMeal(MealType.Lunch, lunch.Id, 2).SetRecipeSnapshot(lunch);
        MealPlanDay day2 = plan.AddDay(2);
        day2.AddMeal(MealType.Dinner, RecipeId.New(), 1);
        var userId = UserId.New();

        MealPlan adopted = plan.Adopt(userId);

        Assert.Multiple(
            () => Assert.NotEqual(plan.Id, adopted.Id),
            () => Assert.Equal(userId, adopted.UserId),
            () => Assert.False(adopted.IsCurated),
            () => Assert.Equal("Plan", adopted.Name),
            () => Assert.Equal("Desc", adopted.Description),
            () => Assert.Equal(DietType.LowCarb, adopted.DietType),
            () => Assert.Equal(3, adopted.DurationDays),
            () => Assert.Equal(1800, adopted.TargetCaloriesPerDay),
            () => Assert.Equal(2, adopted.Days.Count));

        MealPlanDay adoptedDay1 = adopted.Days.First(d => d.DayNumber == 1);
        Assert.Multiple(
            () => Assert.Equal(2, adoptedDay1.Meals.Count),
            () => Assert.Empty(adopted.Days.Single(day => day.DayNumber == 2).Meals),
            () => Assert.Single(day2.Meals),
            () => Assert.Null(adopted.ModifiedOnUtc),
            () => Assert.All(adopted.Days, day => Assert.Null(day.ModifiedOnUtc)));
    }
}
