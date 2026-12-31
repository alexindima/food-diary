using FoodDiary.Modules.Meals.Domain.Entities;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Models;

public sealed record PlannedMealEntry(
    Guid MealId, Guid PlanMealId, DateOnly Date, Guid RecipeId, double Servings, string Revision,
    double? CaloriesPerServing, double? ProteinsPerServing, double? FatsPerServing, double? CarbsPerServing,
    bool CanRemoveFromPlan) {
    public static PlannedMealEntry FromMeal(Meal meal) {
        MealItem item = meal.Items.Single();
        (double? calories, double? proteins, double? fats, double? carbs) = item.GetRecipeServingNutrition();
        return new PlannedMealEntry(meal.Id.Value, meal.SourcePlanMealId!.Value, meal.SourcePlanDate!.Value,
            item.RecipeId!.Value.Value, item.Amount, meal.GetEditRevision(),
            calories, proteins, fats, carbs, meal.CanRemoveFromPlan());
    }
}
