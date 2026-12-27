namespace FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;

// A recipe is read once, but each meal can require its own copies and shopping sources.
public sealed class MealPlanIngredientBudget {
    public const int MaximumIngredientUses = 65_536;
    private int _remaining = MaximumIngredientUses;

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
