using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;

namespace FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;

internal static class GeneratedShoppingQuantity {
    public static double Scale(double amount, int plannedServings, int recipeServings) =>
        amount * (recipeServings > 0 ? (double)plannedServings / recipeServings : 1.0);

    public static double Round(double amount) {
        // Preserve positive fractions too small to represent at the normal shopping precision.
        double rounded = Math.Round(amount, 1, MidpointRounding.ToEven);
        return rounded == 0 ? amount : rounded;
    }

    public static bool IsValidSource(double amount) => double.IsFinite(amount) && amount > 0;
    public static bool IsValidItem(double amount) => IsValidSource(amount) && amount <= ShoppingQuantity.MaximumAmount;
}
