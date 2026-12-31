using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Models;

public sealed record PlannedProductEntry(
    Guid MealId, Guid PlanProductId, Guid ProductId, DateOnly Date, double Amount, string Unit, string Revision,
    double BaseAmount, double? CaloriesPerBase, double? ProteinsPerBase, double? FatsPerBase, double? CarbsPerBase,
    bool CanRemoveFromPlan) {
    public static PlannedProductEntry FromMeal(Meal meal) {
        MealItem item = meal.Items.Single();
        double? Known(ProductNutrient nutrient, double? value) =>
            (item.SnapshotUnknownNutrients & nutrient) == ProductNutrient.None ? value : null;

        return new PlannedProductEntry(meal.Id.Value, meal.SourcePlanMealId!.Value, item.ProductId!.Value.Value,
            meal.SourcePlanDate!.Value, item.Amount, item.SnapshotUnit!, meal.GetEditRevision(), item.SnapshotBaseAmount!.Value,
            Known(ProductNutrient.Calories, item.SnapshotCaloriesPerBase),
            Known(ProductNutrient.Proteins, item.SnapshotProteinsPerBase),
            Known(ProductNutrient.Fats, item.SnapshotFatsPerBase),
            Known(ProductNutrient.Carbs, item.SnapshotCarbsPerBase), meal.CanRemoveFromPlan());
    }
}
