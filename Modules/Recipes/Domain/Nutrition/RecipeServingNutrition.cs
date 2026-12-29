using System.Linq.Expressions;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Domain.Nutrition;

// Scalar expressions for filtering before paging. Match the complete-source branch of
// RecipeNutritionPolicy.Calculate. Missing sources are rejected by the catalog reader.
public sealed record RecipeServingNutrition {
    public RecipeId Id { get; init; }
    public double Amount { get; init; }
    public double SourceBase { get; init; }
    public bool Incomplete { get; init; }
    public double Calories { get; init; }
    public double Protein { get; init; }
    public double Fat { get; init; }
    public double Carbs { get; init; }

    public static Expression<Func<RecipeServingNutrition, RecipeServingNutrition>> Contribution =>
        x => new RecipeServingNutrition {
            Id = x.Id,
            Incomplete = x.Incomplete || x.SourceBase <= 0,
            Calories = x.SourceBase > 0 ? x.Calories * (x.Amount / x.SourceBase) : 0,
            Protein = x.SourceBase > 0 ? x.Protein * (x.Amount / x.SourceBase) : 0,
            Fat = x.SourceBase > 0 ? x.Fat * (x.Amount / x.SourceBase) : 0,
            Carbs = x.SourceBase > 0 ? x.Carbs * (x.Amount / x.SourceBase) : 0,
        };

    // PostgreSQL round(double precision) uses ties to even. Round the whole recipe
    // before dividing by the yield, just as the public detail does.
#pragma warning disable MA0193 // Npgsql translates only the single-argument double precision overload.
    public static Expression<Func<RecipeServingNutrition, RecipeServingNutrition>> RoundTotals =>
        x => new RecipeServingNutrition {
            Id = x.Id,
            Incomplete = x.Incomplete,
            Calories = Math.Round(x.Calories * 100) / 100,
            Protein = Math.Round(x.Protein * 100) / 100,
            Fat = Math.Round(x.Fat * 100) / 100,
            Carbs = Math.Round(x.Carbs * 100) / 100,
        };
#pragma warning restore MA0193
}
