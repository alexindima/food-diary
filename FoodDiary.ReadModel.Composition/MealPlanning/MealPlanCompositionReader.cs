using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.MealPlanning;

public sealed class MealPlanCompositionReader(ICompositionReadContext context) : IMealPlanCompositionReader {
    public async Task<MealPlanReadModel?> GetReadModelByIdAsync(
        MealPlanId id,
        UserId? viewerId,
        CancellationToken cancellationToken = default) {
        return await context.MealPlans
            .AsNoTracking()
            .Where(p => p.Id == id)
            .Select(p => new MealPlanReadModel(
                p.Id.Value,
                p.UserId == null ? null : p.UserId.Value.Value,
                p.Name,
                p.Description,
                p.DietType.ToString(),
                p.DurationDays,
                p.TargetCaloriesPerDay,
                p.IsCurated,
                p.Days
                    .OrderBy(d => d.DayNumber)
                    .Select(d => new MealPlanDayReadModel(
                        d.Id.Value,
                        d.DayNumber,
                        d.Meals
                            .OrderBy(m => m.MealType)
                            .Join(context.Recipes.AsNoTracking().Where(recipe => recipe.Visibility == Visibility.Public || recipe.UserId == viewerId),
                                m => m.RecipeId, recipe => recipe.Id, (m, recipe) => new MealPlanMealReadModel(
                                m.Id.Value,
                                m.MealType.ToString(),
                                m.RecipeId.Value,
                                recipe.Name,
                                m.Servings,
                                recipe.Servings > 0 ? recipe.Servings : 1,
                                recipe.TotalCalories,
                                recipe.TotalProteins,
                                recipe.TotalFats,
                                recipe.TotalCarbs))
                            .ToList()))
                    .ToList()))
            .AsSplitQuery()
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot>> GetRecipeSnapshotsAsync(
        IReadOnlyCollection<RecipeId> ids, UserId? viewerId, CancellationToken cancellationToken = default) {
        var recipes = new Dictionary<RecipeId, RecipeShoppingData>();
        HashSet<RecipeId> requested = [.. ids];
        RecipeId[] frontier = [.. requested];
        while (frontier.Length > 0) {
            IReadOnlyList<RecipeShoppingData> batch = await LoadRecipeBatchAsync(frontier, viewerId, cancellationToken);
            foreach (RecipeShoppingData recipe in batch) {
                recipes.Add(recipe.Id, recipe);
            }
            frontier = [.. batch.SelectMany(recipe => recipe.NestedRecipes)
                .Select(ingredient => ingredient.Id)
                .Where(requested.Add)];
        }

        return ids.Distinct().Where(recipes.ContainsKey).ToDictionary(id => id, id => {
            var ingredients = new List<MealPlanRecipeIngredientSnapshot>();
            AppendIngredients(id, 1, recipes, [], ingredients, cancellationToken);
            RecipeShoppingData recipe = recipes[id];
            return new MealPlanRecipeSnapshot(recipe.Id, recipe.Name, recipe.Servings, [.. ingredients],
                recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs);
        });
    }

    private async Task<IReadOnlyList<RecipeShoppingData>> LoadRecipeBatchAsync(
        RecipeId[] ids, UserId? viewerId, CancellationToken cancellationToken) {
        var recipes = await context.Recipes.AsNoTracking()
            .Where(recipe => Enumerable.Contains(ids, recipe.Id) && (recipe.Visibility == Visibility.Public || recipe.UserId == viewerId))
            .Select(recipe => new { recipe.Id, recipe.Name, recipe.Servings, recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs })
            .ToListAsync(cancellationToken);
        var ingredients = await context.Recipes.AsNoTracking()
            .Where(recipe => Enumerable.Contains(ids, recipe.Id) && (recipe.Visibility == Visibility.Public || recipe.UserId == viewerId))
            .SelectMany(recipe => recipe.Steps.SelectMany(step => step.Ingredients)
                .Select(ingredient => new { RecipeId = recipe.Id, ingredient.ProductId, ingredient.NestedRecipeId, ingredient.Amount, ingredient.PublicName, ingredient.PublicUnit, ingredient.TextName, ingredient.AmountText }))
            .Where(ingredient => ingredient.ProductId.HasValue || ingredient.NestedRecipeId.HasValue || ingredient.TextName != null)
            .GroupJoin(context.Products.AsNoTracking().Where(product => product.Visibility == Visibility.Public || product.UserId == viewerId),
                ingredient => ingredient.ProductId, product => (ProductId?)product.Id,
                (ingredient, products) => new { Ingredient = ingredient, Products = products })
            .SelectMany(row => row.Products.DefaultIfEmpty(), (row, product) => new {
                row.Ingredient.RecipeId,
                NestedRecipeId = row.Ingredient.ProductId.HasValue ? null : row.Ingredient.NestedRecipeId,
                ProductId = product == null ? null : (ProductId?)product.Id,
                row.Ingredient.Amount,
                row.Ingredient.PublicName,
                Name = product == null ? row.Ingredient.PublicName ?? row.Ingredient.TextName : product.Name,
                BaseUnit = product == null ? null : (MeasurementUnit?)product.BaseUnit,
                PublicUnit = product == null ? row.Ingredient.PublicUnit : null,
                Category = product == null ? null : product.Category,
                IsText = !row.Ingredient.ProductId.HasValue && row.Ingredient.TextName != null,
                row.Ingredient.AmountText,
            })
            .ToListAsync(cancellationToken);
        ILookup<RecipeId, MealPlanRecipeIngredientSnapshot> byRecipe = ingredients
            .Where(item => !item.NestedRecipeId.HasValue && !string.IsNullOrWhiteSpace(item.Name))
            .ToLookup(item => item.RecipeId, item => new MealPlanRecipeIngredientSnapshot(item.ProductId,
                item.Amount, item.Name!, item.BaseUnit ?? ParsePublicUnit(item.PublicUnit), item.Category, item.PublicUnit) {
                IsText = item.IsText,
                AmountText = item.AmountText,
            });
        ILookup<RecipeId, NestedRecipeServing> nestedByRecipe = ingredients
            .Where(item => item.NestedRecipeId.HasValue)
            .ToLookup(item => item.RecipeId, item => new NestedRecipeServing(
                item.NestedRecipeId!.Value, item.Amount, item.PublicName, item.PublicUnit));
        return [.. recipes.Select(recipe => new RecipeShoppingData(
            recipe.Id, recipe.Name, recipe.Servings, recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs,
            [.. byRecipe[recipe.Id]],
            [.. nestedByRecipe[recipe.Id]]))];
    }

    private static void AppendIngredients(
        RecipeId id, double factor, IReadOnlyDictionary<RecipeId, RecipeShoppingData> recipes, HashSet<RecipeId> path,
        List<MealPlanRecipeIngredientSnapshot> ingredients, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        if (!recipes.TryGetValue(id, out RecipeShoppingData? recipe) || !path.Add(id)) {
            return;
        }

        foreach (MealPlanRecipeIngredientSnapshot ingredient in recipe.Ingredients) {
            ingredients.Add(ingredient.IsText ? ingredient : ingredient with { Amount = ingredient.Amount * factor });
        }
        foreach (NestedRecipeServing nested in recipe.NestedRecipes) {
            if (recipes.TryGetValue(nested.Id, out RecipeShoppingData? child)) {
                double childServings = Math.Max(1, child.Servings);
                AppendIngredients(nested.Id, factor * nested.Servings / childServings, recipes, path, ingredients, cancellationToken);
            } else if (!string.IsNullOrWhiteSpace(nested.PublicName)) {
                // An inaccessible child may only contribute its explicitly published description.
                ingredients.Add(new MealPlanRecipeIngredientSnapshot(ProductId: null, factor * nested.Servings,
                    nested.PublicName, ParsePublicUnit(nested.PublicUnit), Category: null, nested.PublicUnit));
            }
        }
        path.Remove(id);
    }

    private sealed record RecipeShoppingData(
        RecipeId Id, string Name, int Servings, double? TotalCalories, double? TotalProteins, double? TotalFats, double? TotalCarbs,
        MealPlanRecipeIngredientSnapshot[] Ingredients, NestedRecipeServing[] NestedRecipes);

    private sealed record NestedRecipeServing(RecipeId Id, double Servings, string? PublicName, string? PublicUnit);

    private static MeasurementUnit? ParsePublicUnit(string? unit) =>
        Enum.TryParse(unit, ignoreCase: true, out MeasurementUnit parsed) &&
        string.Equals(Enum.GetName(parsed), unit, StringComparison.OrdinalIgnoreCase) ? parsed : null;
}
