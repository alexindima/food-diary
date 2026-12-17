using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.MealPlanning;

public sealed partial class MealPlanCompositionReader(ICompositionReadContext context) : IMealPlanCompositionReader {
    // Two queries per level. A catalog request itself contains at most 31 days of 20 meals.
    private const int MaximumLevels = 32;
    private const int MaximumRecipes = 4_096;
    private const int MaximumIngredientRows = 32_768;

    public async Task<MealPlanReadModel?> GetReadModelByIdAsync(
        MealPlanId id,
        UserId? viewerId,
        CancellationToken cancellationToken = default) {
        MealPlanReadModel? plan = await context.MealPlans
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
                            .LeftJoin(context.Recipes.AsNoTracking().Where(recipe => recipe.Visibility == Visibility.Public || recipe.UserId == viewerId),
                                m => m.RecipeId, recipe => recipe.Id, (m, recipe) => new MealPlanMealReadModel(
                                m.Id.Value,
                                m.MealType.ToString(),
                                m.RecipeId.Value,
                                recipe == null ? null : recipe.Name,
                                m.Servings,
                                recipe != null && recipe.Servings > 0 ? recipe.Servings : 1,
                                recipe == null ? null : recipe.TotalCalories,
                                recipe == null ? null : recipe.TotalProteins,
                                recipe == null ? null : recipe.TotalFats,
                                recipe == null ? null : recipe.TotalCarbs) { RecipeAccessible = recipe != null })
                            .ToList()))
                    .ToList()))
            // A single bounded days -> meals chain keeps the catalog revision and its content together.
            .AsSingleQuery()
            .FirstOrDefaultAsync(cancellationToken);
        if (plan is null) { return null; }

        // The left join includes the saved meal but no recipe data for an inaccessible
        // reference. Only the opaque revision may depend on those meals outside this reader.
        return plan with {
            CatalogRevision = viewerId is null && plan.UserId is null ? CatalogMealPlanRevision.Compute(plan) : null,
            Days = [.. plan.Days.Select(day => day with { Meals = [.. day.Meals.Where(meal => meal.RecipeAccessible)] })],
        };
    }

    public async Task<IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot>> GetPublicRecipeSummariesAsync(
        IReadOnlyCollection<RecipeId> ids, CancellationToken cancellationToken = default) {
        cancellationToken.ThrowIfCancellationRequested();
        if (ids.Count == 0) { return new Dictionary<RecipeId, MealPlanRecipeSnapshot>(); }

        RecipeId[] requested = [.. ids];
        return await context.Recipes.AsNoTracking()
            .Where(recipe => Enumerable.Contains(requested, recipe.Id) && recipe.Visibility == Visibility.Public)
            .Select(recipe => new { recipe.Id, recipe.Name, recipe.Servings, recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs })
            .ToDictionaryAsync(recipe => recipe.Id, recipe => new MealPlanRecipeSnapshot(recipe.Id, recipe.Name, recipe.Servings,
                [], recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs) {
                IngredientStatus = RecipeIngredientStatus.SummaryOnly,
            }, cancellationToken);
    }

    public async Task<IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot>> GetRecipeSnapshotsAsync(
        IReadOnlyCollection<RecipeId> ids, UserId? viewerId, CancellationToken cancellationToken = default) {
        cancellationToken.ThrowIfCancellationRequested();
        var recipes = new Dictionary<RecipeId, RecipeShoppingData>();
        HashSet<RecipeId> requested = [.. ids];
        RecipeId[] frontier = [.. requested];
        int remainingRows = MaximumIngredientRows;
        int levels = 0;
        bool exceeded = false;
        while (frontier.Length > 0) {
            (IReadOnlyList<RecipeShoppingData> batch, int rows) = await LoadRecipeBatchAsync(
                frontier, viewerId, remainingRows, cancellationToken);
            foreach (RecipeShoppingData recipe in batch) {
                recipes.Add(recipe.Id, recipe);
            }
            remainingRows -= rows;
            levels++;
            frontier = [.. batch.SelectMany(recipe => recipe.NestedRecipes)
                .Select(ingredient => ingredient.Id)
                .Where(requested.Add)];
            if (remainingRows < 0 || requested.Count > MaximumRecipes || (levels >= MaximumLevels && frontier.Length != 0)) {
                exceeded = true;
                break;
            }
        }

        var snapshots = new Dictionary<RecipeId, MealPlanRecipeSnapshot>();
        int remainingWork = IMealPlanCompositionReader.MaximumIngredientUses;
        foreach (RecipeId id in ids.Distinct()) {
            cancellationToken.ThrowIfCancellationRequested();
            if (recipes.TryGetValue(id, out RecipeShoppingData? recipe)) {
                snapshots.Add(id, exceeded || remainingWork <= 0
                    ? recipe.Snapshot([], RecipeIngredientStatus.GraphLimitExceeded)
                    : new IngredientExpansion(recipes, cancellationToken).Expand(recipe, ref remainingWork));
            }
        }
        return snapshots;
    }

    private async Task<(IReadOnlyList<RecipeShoppingData> Recipes, int Rows)> LoadRecipeBatchAsync(
        RecipeId[] ids, UserId? viewerId, int remainingRows, CancellationToken cancellationToken) {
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
            // Never use a truncated batch. One extra row distinguishes overflow from an exact fit.
            .Take(remainingRows + 1)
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
        return ([.. recipes.Select(recipe => new RecipeShoppingData(
            recipe.Id, recipe.Name, recipe.Servings, recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs,
            [.. byRecipe[recipe.Id]],
            [.. nestedByRecipe[recipe.Id]]))], ingredients.Count);
    }

    private sealed record RecipeShoppingData(
        RecipeId Id, string Name, int Servings, double? TotalCalories, double? TotalProteins, double? TotalFats, double? TotalCarbs,
        MealPlanRecipeIngredientSnapshot[] Ingredients, NestedRecipeServing[] NestedRecipes) {
        public MealPlanRecipeSnapshot Snapshot(IReadOnlyList<MealPlanRecipeIngredientSnapshot> ingredients, RecipeIngredientStatus status) =>
            new(Id, Name, Servings, ingredients, TotalCalories, TotalProteins, TotalFats, TotalCarbs) { IngredientStatus = status };
    }

    private sealed record NestedRecipeServing(RecipeId Id, double Servings, string? PublicName, string? PublicUnit);

    private static MeasurementUnit? ParsePublicUnit(string? unit) =>
        Enum.TryParse(unit, ignoreCase: true, out MeasurementUnit parsed) &&
        string.Equals(Enum.GetName(parsed), unit, StringComparison.OrdinalIgnoreCase) ? parsed : null;
}
