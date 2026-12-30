using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.StartMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

public partial class MealPlansFeatureTests {
    [Fact]
    public async Task Start_ProductOnlyWeek_CannotMoveAfterProductBecomesUnavailableAsync() {
        var owner = UserId.New();
        var week = MealPlan.CreateForUser(owner, "Breakfasts", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        var oats = new MealPlanProductSnapshot(ProductId.New(), "Oats", Category: null, MeasurementUnit.G, 100, 1, 320, 10, 5, 60);
        MealPlanProduct breakfast = week.AddDay(1).AddProduct(MealType.Breakfast, oats.Id, 25);
        breakfast.SetProductSnapshot(oats);
        for (int number = 2; number <= 7; number++) {
            week.AddDay(number);
        }
        var repository = new StubMealPlanRepository(plan: null);
        await repository.AddAsync(week, CancellationToken.None);
        var handler = new StartMealPlanCommandHandler(repository, CreateCurrentUserAccessService(), new InlineCatalogTransaction());
        var date = new DateOnly(2028, 3, 1);
        var start = new StartMealPlanCommand(owner.Value, week.Id.Value, date, MealPlanScheduleRevision.None);

        MealPlanModel active = ResultAssert.Success(await handler.Handle(start, CancellationToken.None));
        MealPlanProductModel product = Assert.Single(active.Days[0].Products);
        Assert.Equal(80, product.Calories);
        breakfast.SetProductSnapshot(snapshot: null);
        var move = new StartMealPlanCommand(owner.Value, week.Id.Value, date.AddDays(1), active.ScheduleRevision);
        ResultAssert.Failure(await handler.Handle(move, CancellationToken.None), "MealPlan.RecipeUnavailable");
        Assert.Equal(date, week.StartDate);
    }
}
