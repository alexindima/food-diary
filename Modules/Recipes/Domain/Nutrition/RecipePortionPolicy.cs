using System.Linq.Expressions;

namespace FoodDiary.Modules.Recipes.Domain.Nutrition;

public sealed record RecipePortionPolicy(
    double Calories, double MinimumProtein, double Protein, double Fat, double Carbs, double SnackCalories) {
    // The same bounded expression selects the displayed portion in SQL and the alternative
    // for the opposite meal type on the materialized page. An empty sequence means no fit.
    public Expression<Func<T, IEnumerable<RecipePortion>>> Select<T>(bool snack) where T : RecipeServingBasis {
        double[] amounts = snack ? [0.25, 0.5, 0.75, 1] : [0.5, 0.75, 1, 1.25, 1.5];
        double limit = snack ? Math.Min(Calories, SnackCalories) : Calories;
        return row => amounts
            .Where(amount => limit > 0 && row.Calories * amount <= limit && row.Protein * amount >= MinimumProtein)
            .Select(amount => new RecipePortion {
                Amount = amount,
                ExceedsMacros = row.Fat * amount > Fat || row.Carbs * amount > Carbs,
                MeetsProtein = Protein > 0 && row.Protein * amount >= Protein,
            })
            .OrderBy(portion => portion.ExceedsMacros)
            .ThenByDescending(portion => !portion.ExceedsMacros && portion.MeetsProtein)
            // When all choices exceed a macro, minimize the excess. Otherwise prefer a whole serving.
            .ThenBy(portion => portion.ExceedsMacros ? portion.Amount : Math.Abs(portion.Amount - 1))
            .ThenBy(portion => portion.Amount)
            .Take(1);
    }

    public string Reason(RecipeServingBasis row, RecipePortion portion, bool snack) {
        if (portion.ExceedsMacros) { return "energy"; }
        if (portion.Amount > 1) {
            return row.Protein * (portion.Amount - 0.25) < MinimumProtein ? "minimum" : "protein";
        }
        if (portion.Amount == 1) { return "standard"; }
        if (snack && SnackCalories < Calories && row.Calories * (portion.Amount + 0.25) > SnackCalories) { return "snack"; }
        return row.Calories * (portion.Amount + 0.25) > Calories ? "calories" : "macros";
    }
}
