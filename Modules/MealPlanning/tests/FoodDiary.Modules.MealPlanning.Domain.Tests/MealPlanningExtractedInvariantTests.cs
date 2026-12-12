using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.Events;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;

namespace FoodDiary.Modules.MealPlanning.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class MealPlanningExtractedInvariantTests {
    [Theory]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    [InlineData(0)]
    [InlineData(-1)]
    public void MealPlan_Create_WithInvalidTargetCalories_Throws(double value) {
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            MealPlan.CreateCurated(
                "Plan",
                description: null,
                DietType.Balanced,
                durationDays: 7,
                targetCaloriesPerDay: value));
    }

    [Fact]
    public void ShoppingListItemAddedDomainEvent_WithOverride_ExposesPayload() {
        var occurredOnUtc = new DateTime(2026, 3, 27, 12, 0, 0, DateTimeKind.Utc);
        var shoppingListId = ShoppingListId.New();
        var itemId = ShoppingListItemId.New();
        var productId = ProductId.New();

        var domainEvent = new ShoppingListItemAddedDomainEvent(
            shoppingListId,
            itemId,
            productId,
            "Milk",
            1.5,
            MeasurementUnit.Ml,
            "Dairy",
            aisle: null,
            note: null,
            isChecked: true,
            checkedOnUtc: null,
            sortOrder: 2,
            occurredOnUtc);

        Assert.Multiple(
            () => Assert.Equal(shoppingListId, domainEvent.ShoppingListId),
            () => Assert.Equal(itemId, domainEvent.ShoppingListItemId),
            () => Assert.Equal(productId, domainEvent.ProductId),
            () => Assert.Equal("Milk", domainEvent.Name),
            () => Assert.Equal(1.5, domainEvent.Amount),
            () => Assert.Equal(MeasurementUnit.Ml, domainEvent.Unit),
            () => Assert.Equal("Dairy", domainEvent.Category),
            () => Assert.True(domainEvent.IsChecked),
            () => Assert.Equal(2, domainEvent.SortOrder),
            () => Assert.Equal(occurredOnUtc, domainEvent.OccurredOnUtc));
    }

    [Fact]
    public void UpdateDetails_UnchecksItemAndAttachesNormalizedMealPlanProvenance() {
        var listId = ShoppingListId.New();
        var productId = ProductId.New();
        var planId = MealPlanId.New();
        var mealId = MealPlanMealId.New();
        var recipeId = RecipeId.New();
        var item = ShoppingListItem.Create(
            listId,
            " Apple ",
            ProductId.New(),
            1,
            MeasurementUnit.Pcs,
            " Fruit ",
            isChecked: true,
            sortOrder: 1,
            aisle: " A1 ",
            note: " Ripe ",
            checkedOnUtc: DateTime.UtcNow);

        item.UpdateDetails(
            " Pear ",
            productId,
            2,
            MeasurementUnit.Pcs,
            " Fruit ",
            " A2 ",
            " Green ",
            isChecked: false,
            checkedOnUtc: null,
            sortOrder: 2);
        ShoppingListItemSource source = item.AddMealPlanSource(
            planId,
            mealId,
            recipeId,
            " Dinner ",
            dayNumber: 1,
            " Lunch ",
            amount: 2,
            MeasurementUnit.Pcs);

        Assert.Same(source, Assert.Single(item.Sources));
        Assert.Multiple(
            () => Assert.Equal(listId, item.ShoppingListId),
            () => Assert.Equal(productId, item.ProductId),
            () => Assert.Equal("Pear", item.Name),
            () => Assert.Equal(2, item.Amount),
            () => Assert.Equal(MeasurementUnit.Pcs, item.Unit),
            () => Assert.Equal("Fruit", item.Category),
            () => Assert.Equal("A2", item.Aisle),
            () => Assert.Equal("Green", item.Note),
            () => Assert.False(item.IsChecked),
            () => Assert.Null(item.CheckedOnUtc),
            () => Assert.Equal(2, item.SortOrder));
        Assert.Multiple(
            () => Assert.Equal(item.Id, source.ShoppingListItemId),
            () => Assert.Equal(ShoppingListItemSourceType.MealPlan, source.SourceType),
            () => Assert.Equal(planId, source.MealPlanId),
            () => Assert.Equal(mealId, source.MealPlanMealId),
            () => Assert.Equal(recipeId, source.RecipeId),
            () => Assert.Equal("Dinner", source.Label),
            () => Assert.Equal(1, source.DayNumber),
            () => Assert.Equal("Lunch", source.MealType),
            () => Assert.Equal(2, source.Amount),
            () => Assert.Equal(MeasurementUnit.Pcs, source.Unit));
    }
}
