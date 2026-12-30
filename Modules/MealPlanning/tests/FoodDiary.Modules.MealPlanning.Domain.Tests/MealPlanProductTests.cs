using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.MealPlanning.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class MealPlanProductTests {
    [Fact]
    public void AddProduct_KeepsQuantitiesAndRejectsAnUnrelatedSnapshot() {
        MealPlanDay day = CreateDay();
        var id = ProductId.New();
        MealPlanProduct product = day.AddProduct(MealType.Snack, id, 1.5);
        MealPlanProduct other = day.AddProduct(MealType.Snack, ProductId.New(), 100_000);
        var snapshot = new MealPlanProductSnapshot(id, "Apple", Category: null, MeasurementUnit.Pcs, 1, 1, 85, 0, 0, Carbs: null);
        product.SetProductSnapshot(snapshot);
        Assert.Throws<ArgumentException>(() => product.SetProductSnapshot(snapshot with { Id = other.ProductId }));
        Assert.Multiple(
            () => Assert.Equal(2, day.Products.Count),
            () => Assert.Empty(day.Meals),
            () => Assert.NotEqual(MealPlanProductId.Empty, product.Id),
            () => Assert.NotEqual(other.Id, product.Id),
            () => Assert.Equal(day.Id, product.MealPlanDayId),
            () => Assert.Equal(MealType.Snack, product.MealType),
            () => Assert.Equal(id, product.ProductId),
            () => Assert.Equal(1.5, product.Amount),
            () => Assert.Same(snapshot, product.ProductSnapshot),
            () => Assert.Equal(127.5, snapshot.Scale(snapshot.Calories, product.Amount)),
            () => Assert.Null(snapshot.Scale(snapshot.Carbs, product.Amount)));
        product.SetProductSnapshot(snapshot: null);
        Assert.Null(product.ProductSnapshot);
    }

    [Theory]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    [InlineData(double.NegativeInfinity)]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(100_000.1)]
    public void AddProduct_InvalidAmountDoesNotChangeThePlan(double amount) {
        MealPlanDay day = CreateDay();
        Assert.Throws<ArgumentOutOfRangeException>(() => day.AddProduct(MealType.Lunch, ProductId.New(), amount));
        Assert.Empty(day.Products);
    }

    [Fact]
    public void AddProduct_RejectsMissingProductAndInvalidMealType() {
        MealPlanDay day = CreateDay();
        Assert.Throws<ArgumentException>(() => day.AddProduct(MealType.Lunch, ProductId.Empty, 10));
        Assert.Throws<ArgumentOutOfRangeException>(() => day.AddProduct((MealType)999, ProductId.New(), 10));
        Assert.Empty(day.Products);
    }

    private static MealPlanDay CreateDay() =>
        MealPlan.CreateForUser(UserId.New(), "Week", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null).AddDay(1);
}
