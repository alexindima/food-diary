using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Nutrition;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Recipes;

internal static class RecipeServingSearch {
    internal static async Task<(RecipeId[] Ids, int Total)> GetPageAsync(ICompositionReadContext context,
        IQueryable<Recipe> candidates, RecipeServingFilters filters, string sortBy, int page, int limit,
        UserId viewer, RecipeId[]? recentIds, CancellationToken token) {
        IQueryable<ServingRow> rows = Servings(context, candidates, viewer);
        if (filters.MinCaloriesPerServing is { } lower) { rows = rows.Where(x => x.Calories >= lower); }
        if (filters.MaxCaloriesPerServing is { } maximum) { rows = rows.Where(x => x.Calories <= maximum); }
        if (filters.MinProteinPerServing is { } minimum) { rows = rows.Where(x => x.Protein >= minimum); }
        if (filters.RemainingCalories is { } energy) { rows = rows.Where(x => x.Calories <= energy); }

        int total = await rows.CountAsync(token);
        if ((page - 1) * limit >= total) { return ([], total); }
        double protein = filters.RemainingProtein ?? 0;
        double fat = filters.RemainingFat ?? double.MaxValue;
        double carbs = filters.RemainingCarbs ?? double.MaxValue;
        // Keep the protein section first across pages. Within each visible section the selected sort wins.
        IOrderedQueryable<ServingRow> ranked = rows
            .OrderByDescending(x => protein > 0 && x.Protein >= protein && x.Fat <= fat && x.Carbs <= carbs);
        IOrderedQueryable<ServingRow> ordered = sortBy switch {
            "newest" when recentIds is not null => ranked.ThenBy(x => Array.IndexOf(recentIds, x.Id)),
            "oldest" => ranked.ThenBy(x => x.Created),
            "fastest" => ranked.ThenBy(x => x.Minutes == null).ThenBy(x => x.Minutes),
            "slowest" => ranked.ThenBy(x => x.Minutes == null).ThenByDescending(x => x.Minutes),
#pragma warning disable MA0011 // PostgreSQL lower() matches the existing public listing.
            "name" => ranked.ThenBy(x => x.Name.ToLower()),
            "name_desc" => ranked.ThenByDescending(x => x.Name.ToLower()),
#pragma warning restore MA0011
            _ => ranked.ThenByDescending(x => x.Created),
        };
        RecipeId[] ids = await ordered.ThenBy(x => x.Id).Skip((page - 1) * limit).Take(limit)
            .Select(x => x.Id).ToArrayAsync(token);
        return (ids, total);
    }

    private static IQueryable<ServingRow> Servings(ICompositionReadContext context, IQueryable<Recipe> candidates, UserId viewer) {
        var calculated = Ingredients(context, candidates, viewer)
            .Select(RecipeServingNutrition.Contribution)
            .GroupBy(x => x.Id)
            .Select(group => new RecipeServingNutrition {
                Id = group.Key,
                Incomplete = group.Any(x => x.Incomplete),
                Calories = group.Sum(x => x.Calories),
                Protein = group.Sum(x => x.Protein),
                Fat = group.Sum(x => x.Fat),
                Carbs = group.Sum(x => x.Carbs),
            })
            .Select(RecipeServingNutrition.RoundTotals)
            .Select(x => new {
                x.Id, x.Incomplete, Calories = (double?)x.Calories, Protein = (double?)x.Protein,
                Fat = (double?)x.Fat, Carbs = (double?)x.Carbs,
            });
        // Manual nutrition overrides stored totals. For automatic recipes with no
        // ingredients the public projection falls back to the saved totals.
        var totals =
            from recipe in candidates.AsNoTracking()
            join computed in calculated on recipe.Id equals computed.Id into matches
            from match in matches.DefaultIfEmpty()
            where recipe.Servings > 0 && (match.Calories == null || !match.Incomplete)
            select new {
                Recipe = recipe,
                Calories = !recipe.IsNutritionAutoCalculated ? recipe.ManualCalories ?? recipe.TotalCalories
                    : match.Calories ?? recipe.TotalCalories,
                Protein = !recipe.IsNutritionAutoCalculated ? recipe.ManualProteins ?? recipe.TotalProteins
                    : match.Protein ?? recipe.TotalProteins,
                Fat = !recipe.IsNutritionAutoCalculated ? recipe.ManualFats ?? recipe.TotalFats
                    : match.Fat ?? recipe.TotalFats,
                Carbs = !recipe.IsNutritionAutoCalculated ? recipe.ManualCarbs ?? recipe.TotalCarbs
                    : match.Carbs ?? recipe.TotalCarbs,
            };
        return totals.Where(x => x.Calories >= 0 && x.Protein >= 0 && x.Fat >= 0 && x.Carbs >= 0)
            .Select(x => new ServingRow {
                Id = x.Recipe.Id,
                Name = x.Recipe.Name,
                Minutes = x.Recipe.PrepTime == null && x.Recipe.CookTime == null ? null
                    : (long)(x.Recipe.PrepTime ?? 0) + (x.Recipe.CookTime ?? 0),
                Created = x.Recipe.CreatedOnUtc,
                Calories = x.Calories!.Value / x.Recipe.Servings,
                Protein = x.Protein!.Value / x.Recipe.Servings,
                Fat = x.Fat!.Value / x.Recipe.Servings,
                Carbs = x.Carbs!.Value / x.Recipe.Servings,
            });
    }

    private static IQueryable<RecipeServingNutrition> Ingredients(ICompositionReadContext context, IQueryable<Recipe> candidates, UserId viewer) =>
        from recipe in candidates.AsNoTracking()
        where recipe.IsNutritionAutoCalculated
        from step in recipe.Steps
        from item in step.Ingredients
        join product in context.Products.AsNoTracking() on item.ProductId equals product.Id into products
        from source in products.DefaultIfEmpty()
        select new RecipeServingNutrition {
            Id = recipe.Id,
            Amount = item.Amount,
            Incomplete = item.TextName != null || (source != null
                ? source.UnknownNutrients != ProductNutrient.None || (source.UserId != viewer && source.Visibility != Visibility.Public && item.PublicName == null)
                : item.NestedRecipe == null || item.NestedRecipe.UnknownNutrients != ProductNutrient.None ||
                    item.NestedRecipe.MissingIngredientCount != 0 || (item.NestedRecipe.UserId != viewer && item.NestedRecipe.Visibility != Visibility.Public && item.PublicName == null) ||
                    item.NestedRecipe.TotalCalories == null || item.NestedRecipe.TotalProteins == null ||
                    item.NestedRecipe.TotalFats == null || item.NestedRecipe.TotalCarbs == null),
            SourceBase = source != null ? source.BaseAmount : (int?)item.NestedRecipe!.Servings ?? 0,
            Calories = source != null ? source.CaloriesPerBase : item.NestedRecipe!.TotalCalories ?? 0,
            Protein = source != null ? source.ProteinsPerBase : item.NestedRecipe!.TotalProteins ?? 0,
            Fat = source != null ? source.FatsPerBase : item.NestedRecipe!.TotalFats ?? 0,
            Carbs = source != null ? source.CarbsPerBase : item.NestedRecipe!.TotalCarbs ?? 0,
        };

    private sealed class ServingRow {
        public required RecipeId Id { get; init; }
        public required string Name { get; init; }
        public long? Minutes { get; init; }
        public DateTime Created { get; init; }
        public double Calories { get; init; }
        public double Protein { get; init; }
        public double Fat { get; init; }
        public double Carbs { get; init; }
    }
}
