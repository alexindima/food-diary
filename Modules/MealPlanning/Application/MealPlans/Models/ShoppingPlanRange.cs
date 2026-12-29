using System.Runtime.InteropServices;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;

[StructLayout(LayoutKind.Auto)]
internal readonly record struct ShoppingPlanRange(int Start, int End) {
    internal static Error InvalidRange => new("MealPlan.InvalidShoppingRange",
        "Select consecutive days within the plan.", Kind: ErrorKind.Validation);
    internal static Error Empty => new("MealPlan.NoIngredients",
        "There are no ingredients on the selected days.", Kind: ErrorKind.Validation);

    internal bool Contains(int day) => day >= Start && day <= End;

    internal static bool TryCreate(int? fromDay, int? dayCount, int duration, out ShoppingPlanRange range) {
        if (fromDay is null && dayCount is null) {
            range = new ShoppingPlanRange(1, duration);
            return true;
        }
        if (fromDay is not > 0 || dayCount is not > 0 || dayCount > duration || fromDay > duration - dayCount + 1) {
            range = default;
            return false;
        }

        range = new ShoppingPlanRange(fromDay.Value, fromDay.Value + dayCount.Value - 1);
        return true;
    }
}
