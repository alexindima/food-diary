using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class MealPlanPersistenceShapeTests {
    [Fact]
    public void Schedule_RequiresAPersonalPlanAndEveryDayToFitInTheCalendar() {
        var source = MealPlan.CreateCurated("Week", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        MealPlan copy = source.Adopt(UserId.New());
        var start = new DateOnly(2028, 2, 29);
        Assert.Throws<ArgumentOutOfRangeException>(() => source.Start(start));
        Assert.Throws<ArgumentOutOfRangeException>(() => copy.Start(default));
        copy.Start(start);
        Assert.Throws<ArgumentOutOfRangeException>(() => copy.Start(DateOnly.MaxValue.AddDays(-5)));
        Assert.Multiple(
            () => Assert.Null(source.StartDate),
            () => Assert.Equal(source.Id, copy.SourcePlanId),
            () => Assert.Equal(start, copy.StartDate));
        copy.Start(DateOnly.MaxValue.AddDays(-6));
        Assert.Equal(DateOnly.MaxValue.AddDays(-6), copy.StartDate);
        copy.Finish();
        Assert.Null(copy.StartDate);
        Assert.Equal(source.Id, copy.SourcePlanId);
    }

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
