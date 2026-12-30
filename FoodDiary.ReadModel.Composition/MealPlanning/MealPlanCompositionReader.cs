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
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.ReadModel.Composition.Recipes;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.MealPlanning;

public sealed class MealPlanCompositionReader(ICompositionReadContext context) : IMealPlanCompositionReader {
    // Two queries per level. A catalog request itself contains at most 31 days of 20 meals.
    private const int MaximumRecipes = 4_096;
    private const int MaximumIngredientRows = 32_768;

    public Task<MealPlanReadModel?> GetReadModelByIdAsync(
        MealPlanId id,
        UserId? viewerId,
        CancellationToken cancellationToken = default) =>
        ReadAsync(context.MealPlans.AsNoTracking().Where(plan => plan.Id == id &&
            (viewerId == null || plan.IsCurated || plan.UserId == viewerId)), viewerId, cancellationToken);

    public Task<MealPlanReadModel?> GetActiveReadModelAsync(UserId userId, CancellationToken cancellationToken) =>
        ReadAsync(context.MealPlans.AsNoTracking().Where(plan =>
            plan.UserId == userId && plan.StartDate != null && !plan.IsCurated), userId, cancellationToken);

    private async Task<MealPlanReadModel?> ReadAsync(
        IQueryable<MealPlan> plans, UserId? viewerId, CancellationToken cancellationToken) {
        var row = await plans.AsNoTracking()
            .LeftJoin(context.MealPlans.AsNoTracking().Where(copy => copy.UserId == viewerId && copy.SourcePlanId != null),
                plan => (MealPlanId?)plan.Id, copy => copy.SourcePlanId, (p, copy) => new {
                    p.SourcePlanId,
                    SavedPlanId = copy == null ? (MealPlanId?)null : copy.Id,
                    StartDate = p.UserId != null || copy == null ? p.StartDate : copy.StartDate,
                    ScheduleModified = p.UserId != null || copy == null ? p.ModifiedOnUtc : copy.ModifiedOnUtc,
                    Plan = new MealPlanReadModel(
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
                                        recipe == null ? null : recipe.TotalCarbs) {
                                            RecipeAccessible = recipe != null,
                                            RecipeImageUrl = recipe == null ? null : recipe.ImageUrl,
                                        })
                                    .ToList()))
                            .ToList()),
                })
            // A single bounded days -> meals chain keeps the catalog revision and its content together.
            .AsSingleQuery()
            .FirstOrDefaultAsync(cancellationToken);
        if (row is null) { return null; }
        MealPlanReadModel plan = row.Plan with {
            SourcePlanId = row.SourcePlanId?.Value,
            SavedPlanId = row.Plan.UserId is null ? row.SavedPlanId?.Value : row.Plan.Id,
            StartDate = row.StartDate,
            ScheduleRevision = MealPlanScheduleRevision.Compute(row.SavedPlanId?.Value ?? row.Plan.Id, row.StartDate, row.ScheduleModified),
        };

        if (viewerId is { } owner) {
            if (plan.UserId == owner.Value) {
                plan = await WithProductsAsync(plan, owner, cancellationToken);
            }
            RecipeId[] ids = [.. plan.Days.SelectMany(day => day.Meals).Where(meal => meal.RecipeAccessible)
                .Select(meal => new RecipeId(meal.RecipeId)).Distinct()];
            IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> recipes =
                await GetVisibleRecipeSummariesAsync(ids, owner, cancellationToken);
            return plan with {
                Days = [.. plan.Days.Select(day => day with {
                    HasUnavailableMeals = day.HasUnavailableMeals || day.Meals.Any(meal => !recipes.ContainsKey(new RecipeId(meal.RecipeId))),
                    Meals = [.. day.Meals.Where(meal => recipes.ContainsKey(new RecipeId(meal.RecipeId)))
                        .Select(meal => WithNutrition(meal, recipes[new RecipeId(meal.RecipeId)]))],
                })],
            };
        }

        // The left join includes the saved meal but no recipe data for an inaccessible
        // reference. Only the opaque revision may depend on those meals outside this reader.
        return plan with {
            CatalogRevision = viewerId is null && plan.UserId is null ? CatalogMealPlanRevision.Compute(plan) : null,
            Days = [.. plan.Days.Select(day => day with { Meals = [.. day.Meals.Where(meal => meal.RecipeAccessible)] })],
        };
    }

    private async Task<MealPlanReadModel> WithProductsAsync(
        MealPlanReadModel plan, UserId owner, CancellationToken cancellationToken) {
        // Read this sibling collection once within the caller's snapshot, without multiplying meals by products.
        var id = new MealPlanId(plan.Id);
        var rows = await context.MealPlans.AsNoTracking()
            .Where(item => item.Id == id && item.UserId == owner)
            .SelectMany(item => item.Days).SelectMany(day => day.Products)
            .OrderBy(item => item.MealType).ThenBy(item => item.Id)
            .Select(item => new { item.Id, item.MealPlanDayId, item.MealType, item.ProductId, item.Amount })
            .ToListAsync(cancellationToken);
        if (rows.Count == 0) { return plan; }

        IReadOnlyDictionary<Guid, MealPlanProductSnapshot> products = await GetVisibleProductsAsync(
            [.. rows.Select(item => item.ProductId.Value).Distinct()], owner, cancellationToken);
        var byDay = rows.ToLookup(item => item.MealPlanDayId.Value);
        return plan with {
            Days = [.. plan.Days.Select(day => day with {
                HasUnavailableMeals = byDay[day.Id].Any(item => !products.ContainsKey(item.ProductId.Value)),
                Products = [.. byDay[day.Id].Where(item => products.ContainsKey(item.ProductId.Value))
                    .Select(item => new MealPlanProductReadModel(
                        item.Id.Value, item.MealType.ToString(), item.Amount, products[item.ProductId.Value]))],
            })],
        };
    }

    public async Task<IReadOnlyDictionary<Guid, MealPlanProductSnapshot>> GetVisibleProductsAsync(
        IReadOnlyCollection<Guid> ids, UserId userId, CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        if (ids.Count == 0) { return new Dictionary<Guid, MealPlanProductSnapshot>(); }
        ProductId[] requested = [.. ids.Select(id => new ProductId(id))];
        return await context.Products.AsNoTracking()
            .Where(product => Enumerable.Contains(requested, product.Id)
                && (product.UserId == userId || product.Visibility == Visibility.Public))
            .Select(product => new {
                product.Id,
                product.Name,
                product.Category,
                product.BaseUnit,
                product.BaseAmount,
                product.MeasurementRevision,
                product.UnknownNutrients,
                product.CaloriesPerBase,
                product.ProteinsPerBase,
                product.FatsPerBase,
                product.CarbsPerBase,
            })
            .ToDictionaryAsync(product => product.Id.Value, product => new MealPlanProductSnapshot(
                product.Id, product.Name, product.Category, product.BaseUnit, product.BaseAmount, product.MeasurementRevision,
                product.UnknownNutrients.HasFlag(ProductNutrient.Calories) ? null : product.CaloriesPerBase,
                product.UnknownNutrients.HasFlag(ProductNutrient.Proteins) ? null : product.ProteinsPerBase,
                product.UnknownNutrients.HasFlag(ProductNutrient.Fats) ? null : product.FatsPerBase,
                product.UnknownNutrients.HasFlag(ProductNutrient.Carbs) ? null : product.CarbsPerBase), cancellationToken);
    }

    private static MealPlanMealReadModel WithNutrition(MealPlanMealReadModel meal, MealPlanRecipeSnapshot recipe) =>
        meal with {
            RecipeName = recipe.Name,
            RecipeImageUrl = recipe.ImageUrl,
            RecipeServingRevision = recipe.ServingRevision,
            RecipeServings = recipe.Servings,
            RecipeTotalCalories = recipe.TotalCalories,
            RecipeTotalProteins = recipe.TotalProteins,
            RecipeTotalFats = recipe.TotalFats,
            RecipeTotalCarbs = recipe.TotalCarbs,
        };

    public async Task<IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot>> GetVisibleRecipeSummariesAsync(
        IReadOnlyCollection<RecipeId> ids, UserId userId, CancellationToken cancellationToken) {
        IReadOnlyDictionary<RecipeId, RecipeNutritionSnapshot> recipes = await new RecipeNutritionReadService(context)
            .GetAccessibleByIdsAsync(ids, userId, cancellationToken);
        return recipes.Values.ToDictionary(recipe => recipe.Id, recipe => new MealPlanRecipeSnapshot(
            recipe.Id, recipe.Name, recipe.Servings, [],
            recipe.UnknownNutrients.HasFlag(ProductNutrient.Calories) ? null : recipe.TotalCalories,
            recipe.UnknownNutrients.HasFlag(ProductNutrient.Proteins) ? null : recipe.TotalProteins,
            recipe.UnknownNutrients.HasFlag(ProductNutrient.Fats) ? null : recipe.TotalFats,
            recipe.UnknownNutrients.HasFlag(ProductNutrient.Carbs) ? null : recipe.TotalCarbs) {
            ImageUrl = recipe.ImageUrl,
            ServingRevision = recipe.ServingRevision,
            IngredientStatus = RecipeIngredientStatus.SummaryOnly,
        });
    }

    // A page can reference many plans. Only fetch the stored calorie basis and visible cover,
    // without walking any recipe's ingredients or treating unknown calories as zero.
    public async Task<IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot>> GetCardRecipesAsync(
        IReadOnlyCollection<RecipeId> ids, UserId userId, CancellationToken cancellationToken) {
        if (ids.Count == 0) { return new Dictionary<RecipeId, MealPlanRecipeSnapshot>(); }
        RecipeId[] requested = [.. ids];
        return await context.Recipes.AsNoTracking()
            .Where(recipe => Enumerable.Contains(requested, recipe.Id)
                && (recipe.Visibility == Visibility.Public || recipe.UserId == userId))
            .Select(recipe => new {
                recipe.Id,
                recipe.Name,
                recipe.Servings,
                recipe.ImageUrl,
                Calories = recipe.IsNutritionAutoCalculated ? recipe.TotalCalories : recipe.ManualCalories ?? recipe.TotalCalories,
                Incomplete = recipe.IsNutritionAutoCalculated &&
                    ((recipe.UnknownNutrients & ProductNutrient.Calories) != ProductNutrient.None || recipe.MissingIngredientCount > 0),
            })
            .ToDictionaryAsync(recipe => recipe.Id, recipe => new MealPlanRecipeSnapshot(
                recipe.Id, recipe.Name, recipe.Servings, [], recipe.Incomplete ? null : recipe.Calories) {
                ImageUrl = recipe.ImageUrl,
                IngredientStatus = RecipeIngredientStatus.SummaryOnly,
            }, cancellationToken);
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
        var recipes = new Dictionary<RecipeId, MealPlanRecipeNode>();
        HashSet<RecipeId> requested = [.. ids];
        RecipeId[] frontier = [.. requested];
        int remainingRows = MaximumIngredientRows;
        int levels = 0;
        bool exceeded = false;
        while (frontier.Length > 0) {
            (IReadOnlyList<MealPlanRecipeNode> batch, int rows) = await LoadRecipeBatchAsync(
                frontier, viewerId, remainingRows, cancellationToken);
            foreach (MealPlanRecipeNode recipe in batch) {
                recipes.Add(recipe.Id, recipe);
            }
            remainingRows -= rows;
            levels++;
            frontier = [.. batch.SelectMany(recipe => recipe.NestedRecipes)
                .Select(ingredient => ingredient.Id)
                .Where(requested.Add)];
            if (remainingRows < 0 || requested.Count > MaximumRecipes || (levels >= MealPlanIngredientGraph.MaximumLevels && frontier.Length != 0)) {
                exceeded = true;
                break;
            }
        }

        return MealPlanIngredientGraph.Expand(ids, recipes, exceeded, cancellationToken);
    }

    private async Task<(IReadOnlyList<MealPlanRecipeNode> Recipes, int Rows)> LoadRecipeBatchAsync(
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
                item.Amount, item.Name!, item.BaseUnit ?? MealPlanRecipeIngredientSnapshot.ParsePublicUnit(item.PublicUnit), item.Category, item.PublicUnit) {
                IsText = item.IsText,
                AmountText = item.AmountText,
            });
        ILookup<RecipeId, NestedRecipeServing> nestedByRecipe = ingredients
            .Where(item => item.NestedRecipeId.HasValue)
            .ToLookup(item => item.RecipeId, item => new NestedRecipeServing(
                item.NestedRecipeId!.Value, item.Amount, item.PublicName, item.PublicUnit));
        // The published name remains useful to existing readers but cannot establish the full composition.
        HashSet<RecipeId> hiddenProducts = [.. ingredients
            .Where(item => !item.IsText && !item.NestedRecipeId.HasValue && !item.ProductId.HasValue)
            .Select(item => item.RecipeId)];
        return ([.. recipes.Select(recipe => new MealPlanRecipeNode(
            recipe.Id, recipe.Name, recipe.Servings, recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs,
            [.. byRecipe[recipe.Id]],
            [.. nestedByRecipe[recipe.Id]]) { HasHiddenIngredients = hiddenProducts.Contains(recipe.Id) })], ingredients.Count);
    }
}
