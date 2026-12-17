namespace FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;

// A recipe is read once, but each meal can require its own copies and shopping sources.
public sealed class MealPlanIngredientBudget {
    private int _remaining = IMealPlanCompositionReader.MaximumIngredientUses;

    public bool TryReserve(int ingredientCount, int occurrences = 1) {
        ArgumentOutOfRangeException.ThrowIfNegative(ingredientCount);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(occurrences);
        if (ingredientCount > _remaining / occurrences) {
            return false;
        }
        _remaining -= ingredientCount * occurrences;
        return true;
    }
}
