using FoodDiary.Modules.Meals.Domain.Entities;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Models;

public sealed record PlannedMealEntry(
    Guid MealId, Guid PlanMealId, DateOnly Date, Guid RecipeId, double Servings, string Revision) {
    public static PlannedMealEntry FromMeal(Meal meal) {
        MealItem item = meal.Items.Single();
        return new PlannedMealEntry(meal.Id.Value, meal.SourcePlanMealId!.Value, meal.SourcePlanDate!.Value,
            item.RecipeId!.Value.Value, item.Amount, meal.GetEditRevision());
    }
}
