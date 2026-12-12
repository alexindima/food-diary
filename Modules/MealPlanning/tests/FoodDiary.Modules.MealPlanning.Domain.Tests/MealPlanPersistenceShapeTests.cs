using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class MealPlanPersistenceShapeTests {
    [Fact]
    public void CreateForUser_StartsAnEmptyPersonalPlanWithoutAnImplicitCalorieTarget() {
        var ownerId = UserId.New();

        var plan = MealPlan.CreateForUser(
            ownerId,
            name: " Plan ",
            description: null,
            DietType.Balanced,
            durationDays: 1,
            targetCaloriesPerDay: null);

        Assert.Multiple(
            () => Assert.Equal(ownerId, plan.UserId),
            () => Assert.False(plan.IsCurated),
            () => Assert.Equal("Plan", plan.Name),
            () => Assert.Null(plan.Description),
            () => Assert.Equal(DietType.Balanced, plan.DietType),
            () => Assert.Equal(1, plan.DurationDays),
            () => Assert.Null(plan.TargetCaloriesPerDay),
            () => Assert.Empty(plan.Days));
    }
}
