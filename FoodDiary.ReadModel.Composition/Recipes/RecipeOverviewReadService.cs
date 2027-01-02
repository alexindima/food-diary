using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Nutrition;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.FoodQuality.ValueObjects;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Recipes;

internal sealed class RecipeOverviewReadService(ICompositionReadContext context) : IRecipeOverviewReadService {
    private const string LikeEscapeCharacter = "\\";

    public Task<int> CountOwnedAsync(UserId userId, CancellationToken cancellationToken = default) =>
        context.Recipes.AsNoTracking().CountAsync(recipe => recipe.UserId == userId, cancellationToken);

    public async Task<(IReadOnlyList<RecipeOverviewReadItem> Items, int TotalItems)> GetPagedAsync(
        UserId userId,
        bool includePublic,
        int page,
        int limit,
        RecipeQueryFilters filters,
        CancellationToken cancellationToken = default) {
        int pageNumber = PaginationPolicy.NormalizePage(page);
        int pageSize = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1);

        IQueryable<Recipe> query = ApplyFilters(CreateBaseQuery(userId, includePublic), filters, userId);

        RecipeId[]? recentIds = filters.RecentIds?.ToArray();
        if (recentIds is { Length: 0 }) { return ([], 0); }
        if (recentIds is not null) {
            query = query.AsNoTracking().Where(recipe => Enumerable.Contains(recentIds, recipe.Id));
        }

        if (filters.FavoriteOwnerId is { } favoriteOwner) {
            query = query.AsNoTracking().Where(recipe => context.FavoriteRecipes.AsNoTracking()
                .Any(favorite => favorite.UserId == favoriteOwner && favorite.RecipeId == recipe.Id));
        }

        int totalItems;
        List<RecipeOverviewReadRow> rows;
        if (filters.Serving is { IsActive: true } serving) {
            // Page IDs first so EF's split reads for ingredients and images never repeat the nutrition aggregation.
            (RecipeServingSearch.Hit[] hits, totalItems) = await RecipeServingSearch.GetPageAsync(context, query, serving, filters.SortBy,
                pageNumber, pageSize, userId, recentIds, cancellationToken);
            if (hits.Length == 0) { return ([], totalItems); }
            RecipeId[] ids = Array.ConvertAll(hits, hit => hit.Id);
            Dictionary<RecipeId, RecipeOverviewReadRow> selected = await ProjectRows(
                    query.AsNoTracking().Where(recipe => Enumerable.Contains(ids, recipe.Id)), userId, filters.Picker)
                .ToDictionaryAsync(row => row.Id, cancellationToken);
            IReadOnlyDictionary<Guid, double?> pageMasses = await ReadNestedMassesAsync(selected.Values, userId, cancellationToken);
            return (Array.ConvertAll(hits, hit => ToReadItem(selected[hit.Id], userId, pageMasses, hit.Suggestion)), totalItems);
        } else {
            totalItems = await query.AsNoTracking().CountAsync(cancellationToken);
            rows = await ProjectRows(ApplyOrdering(query.AsNoTracking(), filters.SortBy, recentIds).AsNoTracking()
                    .Skip((pageNumber - 1) * pageSize)
                    .Take(pageSize), userId, filters.Picker)
                .ToListAsync(cancellationToken);
        }

        IReadOnlyDictionary<Guid, double?> masses = await ReadNestedMassesAsync(rows, userId, cancellationToken);
        return (rows.ConvertAll(row => ToReadItem(row, userId, masses)), totalItems);
    }

    public async Task<IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem>> GetByIdsWithUsageAsync(
        IEnumerable<RecipeId> ids,
        UserId userId,
        bool includePublic = true,
        CancellationToken cancellationToken = default) {
        var recipeIds = ids.Distinct().ToList();
        if (recipeIds.Count == 0) {
            return new Dictionary<RecipeId, RecipeOverviewReadItem>();
        }

        List<RecipeOverviewReadRow> rows = await ProjectRows(CreateBaseQuery(userId, includePublic).AsNoTracking()
                .Where(r => recipeIds.Contains(r.Id)), userId)
            .ToListAsync(cancellationToken);

        IReadOnlyDictionary<Guid, double?> masses = await ReadNestedMassesAsync(rows, userId, cancellationToken);
        return rows.ToDictionary(row => row.Id, row => ToReadItem(row, userId, masses));
    }

    public async Task<(IReadOnlyList<RecipeOverviewReadItem> Items, int TotalItems)> GetExplorePagedAsync(
        UserId currentUserId,
        int page,
        int limit,
        string? search,
        string? category,
        int? maxPrepTime,
        string sortBy,
        CancellationToken cancellationToken = default) {
        int pageNumber = PaginationPolicy.NormalizePage(page);
        int pageSize = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1, maxPageSize: 50);

        IQueryable<Recipe> query = ApplyExploreFilters(
            context.Recipes
                .AsNoTracking()
                .AsSplitQuery()
                .Where(r => r.Visibility == Visibility.Public),
            search,
            category,
            maxPrepTime);

        int totalItems = await query.AsNoTracking().CountAsync(cancellationToken);
        IQueryable<Recipe> orderedQuery = string.Equals(sortBy, "popular", StringComparison.OrdinalIgnoreCase)
            ? query.AsNoTracking().OrderByDescending(r => context.MealItems.AsNoTracking().Count(item => item.RecipeId == r.Id) + r.NestedRecipeUsages.Count +
                context.MealPlans.AsNoTracking().SelectMany(plan => plan.Days).SelectMany(day => day.Meals)
                    .Count(meal => meal.RecipeId == r.Id)).ThenByDescending(r => r.CreatedOnUtc).ThenBy(r => r.Id)
            : query.AsNoTracking().OrderByDescending(r => r.CreatedOnUtc).ThenBy(r => r.Id);

        List<RecipeOverviewReadRow> rows = await ProjectRows(orderedQuery.AsNoTracking()
                .Skip((pageNumber - 1) * pageSize)
                .Take(pageSize), currentUserId)
            .ToListAsync(cancellationToken);

        IReadOnlyDictionary<Guid, double?> masses = await ReadNestedMassesAsync(rows, currentUserId, cancellationToken);
        return (rows.ConvertAll(row => ToReadItem(row, currentUserId, masses)), totalItems);
    }

    private IQueryable<Recipe> CreateBaseQuery(UserId userId, bool includePublic) =>
        context.Recipes
            .AsNoTracking()
            .AsSplitQuery()
            .Where(includePublic
                ? r => r.UserId == userId || r.Visibility == Visibility.Public
                : r => r.UserId == userId);

    private static IOrderedQueryable<Recipe> ApplyOrdering(IQueryable<Recipe> query, string sortBy, RecipeId[]? recentIds) => sortBy switch {
        "newest" when recentIds is not null => query.AsNoTracking().OrderBy(r => Array.IndexOf(recentIds, r.Id)).ThenBy(r => r.Id),
        "oldest" => query.AsNoTracking().OrderBy(r => r.CreatedOnUtc).ThenBy(r => r.Id),
        "slowest" => query.AsNoTracking().OrderBy(r => r.PrepTime == null && r.CookTime == null)
            .ThenByDescending(r => (long)(r.PrepTime ?? 0) + (r.CookTime ?? 0)).ThenBy(r => r.Id),
        "fastest" => query.AsNoTracking().OrderBy(r => r.PrepTime == null && r.CookTime == null)
            .ThenBy(r => (long)(r.PrepTime ?? 0) + (r.CookTime ?? 0)).ThenBy(r => r.Id),
#pragma warning disable MA0011 // EF translates parameterless ToLower to PostgreSQL lower; culture overloads cannot be translated.
        "name" => query.AsNoTracking().OrderBy(r => r.Name.ToLower()).ThenBy(r => r.Id),
        "name_desc" => query.AsNoTracking().OrderByDescending(r => r.Name.ToLower()).ThenBy(r => r.Id),
#pragma warning restore MA0011
        _ => query.AsNoTracking().OrderByDescending(r => r.CreatedOnUtc).ThenBy(r => r.Id),
    };

    private IQueryable<Recipe> ApplyFilters(IQueryable<Recipe> query, RecipeQueryFilters filters, UserId viewer) {
        if (filters.ExcludedRecipeId is { } excluded) {
            query = query.AsNoTracking().Where(recipe => recipe.Id != excluded);
        }
        if (filters.Language is not null) { query = query.AsNoTracking().Where(r => r.Language == filters.Language); }
        if (!string.IsNullOrWhiteSpace(filters.Search)) {
            string normalized = $"%{EscapeLikePattern(filters.Search.Trim())}%";
            query = query.AsNoTracking().Where(r =>
                EF.Functions.ILike(r.Name, normalized, LikeEscapeCharacter) ||
                EF.Functions.ILike(r.Description ?? string.Empty, normalized, LikeEscapeCharacter) ||
                (filters.SearchIngredients && r.Steps.SelectMany(step => step.Ingredients).Any(item =>
                    EF.Functions.ILike(item.TextName ?? string.Empty, normalized, LikeEscapeCharacter) ||
                    EF.Functions.ILike(item.PublicName ?? string.Empty, normalized, LikeEscapeCharacter) ||
                    context.Products.AsNoTracking().Any(product => product.Id == item.ProductId &&
                        (product.UserId == viewer || product.Visibility == Visibility.Public) &&
                        EF.Functions.ILike(product.Name, normalized, LikeEscapeCharacter)) ||
                    (item.NestedRecipe != null && (item.NestedRecipe.UserId == viewer || item.NestedRecipe.Visibility == Visibility.Public) &&
                        EF.Functions.ILike(item.NestedRecipe.Name, normalized, LikeEscapeCharacter)))));
        }

        if (!string.IsNullOrWhiteSpace(filters.Category)) {
            RecipeCategory category = RecipeCategoryCodes.Parse(filters.Category);
            query = query.AsNoTracking().Where(r => r.Category == category);
        }

        if (filters.MaxTotalTime.HasValue) {
            int maxTotalTime = filters.MaxTotalTime.Value;
            query = query.AsNoTracking().Where(r => (r.PrepTime != null || r.CookTime != null) &&
                (long)(r.PrepTime ?? 0) + (r.CookTime ?? 0) <= maxTotalTime);
        }

        if (filters.CaloriesFrom.HasValue) {
            query = query.AsNoTracking().Where(r => (r.ManualCalories ?? r.TotalCalories ?? 0) >= filters.CaloriesFrom.Value);
        }

        if (filters.CaloriesTo.HasValue) {
            query = query.AsNoTracking().Where(r => (r.ManualCalories ?? r.TotalCalories ?? 0) <= filters.CaloriesTo.Value);
        }

        if (filters.HasImage is { } hasImage) {
            // The card falls back to gallery and step photos. Only the owner can preview
            // a managed asset that has no URL. Apply the same predicate before paging.
            query = query.AsNoTracking().Where(r => (
                !string.IsNullOrWhiteSpace(r.ImageUrl) || (r.UserId == viewer && r.ImageAssetId != null) ||
                r.Images.Any() || r.Steps.Any(step =>
                    !string.IsNullOrWhiteSpace(step.ImageUrl) || (r.UserId == viewer && step.ImageAssetId != null) ||
                    step.Images.Any())) == hasImage);
        }

        return query;
    }

    private static IQueryable<Recipe> ApplyExploreFilters(
        IQueryable<Recipe> query,
        string? search,
        string? category,
        int? maxPrepTime) {
        if (!string.IsNullOrWhiteSpace(search)) {
            string pattern = $"%{EscapeLikePattern(search.Trim())}%";
            query = query.AsNoTracking().Where(r =>
                EF.Functions.ILike(r.Name, pattern, LikeEscapeCharacter) ||
                (r.Description != null && EF.Functions.ILike(r.Description, pattern, LikeEscapeCharacter)));
        }

        if (!string.IsNullOrWhiteSpace(category)) {
            RecipeCategory selectedCategory = RecipeCategoryCodes.Parse(category);
            query = query.AsNoTracking().Where(r => r.Category == selectedCategory);
        }

        if (maxPrepTime.HasValue) {
            query = query.AsNoTracking().Where(r => r.PrepTime <= maxPrepTime.Value);
        }

        return query;
    }

    private IQueryable<RecipeOverviewReadRow> ProjectRows(IQueryable<Recipe> query, UserId currentUserId, bool picker = false) =>
        picker ? ProjectPickerRows(query, currentUserId) : query.AsNoTracking().Select(recipe => new RecipeOverviewReadRow(
            recipe.Id, recipe.UserId, context.Users.AsNoTracking().Where(user => user.Id == recipe.UserId).Select(user => user.FirstName).FirstOrDefault(), recipe.Language, recipe.LanguageConfirmed, recipe.Name, recipe.Description, recipe.Comment,
            recipe.Category, recipe.ImageUrl, recipe.ImageAssetId, recipe.PrepTime, recipe.CookTime,
            recipe.Servings, recipe.CookedWeightGrams, recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs,
            recipe.TotalFiber, recipe.TotalAlcohol, recipe.IsNutritionAutoCalculated,
            recipe.ManualCalories, recipe.ManualProteins, recipe.ManualFats, recipe.ManualCarbs,
            recipe.ManualFiber, recipe.ManualAlcohol, recipe.Visibility,
            context.MealItems.AsNoTracking().Count(item => item.RecipeId == recipe.Id) + recipe.NestedRecipeUsages.Count +
                context.MealPlans.AsNoTracking().SelectMany(plan => plan.Days).SelectMany(day => day.Meals)
                    .Count(meal => meal.RecipeId == recipe.Id), recipe.CreatedOnUtc,
            recipe.Steps
                .OrderBy(step => step.StepNumber)
                .Select(step => new RecipeOverviewStepReadItem(
                    step.Id.Value,
                    step.StepNumber,
                    step.Title,
                    step.Instruction,
                    step.ImageUrl,
                    step.ImageAssetId.HasValue ? step.ImageAssetId.Value.Value : null,
                    step.Ingredients.OrderBy(ingredient => ingredient.Position).SelectMany(
                        ingredient => context.Products.AsNoTracking().Where(product => product.Id == ingredient.ProductId).DefaultIfEmpty(),
                        (ingredient, product) => new RecipeOverviewIngredientReadItem(
                        ingredient.Id.Value,
                        ingredient.Amount,
                        ingredient.ProductId.HasValue ? ingredient.ProductId.Value.Value : null,
                        product != null ? product.Name : null,
                        product != null ? product.BaseUnit.ToString() : null,
                        product != null ? product.BaseAmount : null,
                        product != null ? product.CaloriesPerBase : null,
                        product != null ? product.ProteinsPerBase : null,
                        product != null ? product.FatsPerBase : null,
                        product != null ? product.CarbsPerBase : null,
                        product != null ? product.FiberPerBase : null,
                        product != null ? product.AlcoholPerBase : null,
                        ingredient.NestedRecipeId.HasValue ? ingredient.NestedRecipeId.Value.Value : null,
                        ingredient.NestedRecipe != null ? ingredient.NestedRecipe.Name : null,
                        ingredient.NestedRecipe != null ? ingredient.NestedRecipe.Servings : null,
                        ingredient.NestedRecipe != null ? ingredient.NestedRecipe.TotalCalories : null,
                        ingredient.NestedRecipe != null ? ingredient.NestedRecipe.TotalProteins : null,
                        ingredient.NestedRecipe != null ? ingredient.NestedRecipe.TotalFats : null,
                        ingredient.NestedRecipe != null ? ingredient.NestedRecipe.TotalCarbs : null,
                        ingredient.NestedRecipe != null ? ingredient.NestedRecipe.TotalFiber : null,
                        ingredient.NestedRecipe != null ? ingredient.NestedRecipe.TotalAlcohol : null,
                        product == null || product.UserId == currentUserId || product.Visibility == Visibility.Public,
                        ingredient.NestedRecipe == null || ingredient.NestedRecipe.UserId == currentUserId || ingredient.NestedRecipe.Visibility == Visibility.Public) {
                            ProductMeasurementRevision = product != null ? product.MeasurementRevision : null,
                            UnknownNutrients = (product != null ? product.UnknownNutrients : ProductNutrient.None)
                                | (ingredient.NestedRecipe != null ? ingredient.NestedRecipe.UnknownNutrients : ProductNutrient.None)
                                | (ingredient.TextName != null ? ProductNutrientFields.All : ProductNutrient.None),
                            PublicName = ingredient.PublicName,
                            PublicUnit = ingredient.PublicUnit,
                            TextName = ingredient.TextName,
                            AmountText = ingredient.AmountText,
                            NestedRecipeTotalGrams = ingredient.NestedRecipe != null ? ingredient.NestedRecipe.CookedWeightGrams : null,
                            NestedRecipeMissingIngredientCount = ingredient.NestedRecipe != null ? ingredient.NestedRecipe.MissingIngredientCount : 0,
                        })
                        .ToList()) { Images = step.Images.OrderBy(image => image.Position).Select(image => new RecipeImageReadItem(image.ImageAssetId.Value, image.ImageUrl)).ToList() })
                .ToList(), recipe.Images.OrderBy(image => image.Position).Select(image => new RecipeImageReadItem(image.ImageAssetId.Value, image.ImageUrl)).ToList()));

    // Only the page's scalar ingredient facts are needed to recalculate live nutrition and serving
    // revisions. Keep the same order as the detail reader without materializing steps or galleries.
    private IQueryable<RecipeOverviewReadRow> ProjectPickerRows(IQueryable<Recipe> query, UserId viewer) =>
        query.AsNoTracking().Select(recipe => new RecipeOverviewReadRow(
            recipe.Id, recipe.UserId, AuthorName: null, recipe.Language, recipe.LanguageConfirmed, recipe.Name, Description: null, Comment: null,
            recipe.Category, recipe.ImageUrl, recipe.ImageAssetId, recipe.PrepTime, recipe.CookTime,
            recipe.Servings, recipe.CookedWeightGrams, recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs,
            recipe.TotalFiber, recipe.TotalAlcohol, recipe.IsNutritionAutoCalculated,
            recipe.ManualCalories, recipe.ManualProteins, recipe.ManualFats, recipe.ManualCarbs,
            recipe.ManualFiber, recipe.ManualAlcohol, recipe.Visibility, 0, recipe.CreatedOnUtc,
            Array.Empty<RecipeOverviewStepReadItem>(), Array.Empty<RecipeImageReadItem>()) {
                PickerIngredients = recipe.Steps
                    .SelectMany(step => step.Ingredients, (step, item) => new { step.StepNumber, Item = item })
                    .OrderBy(row => row.StepNumber).ThenBy(row => row.Item.Position)
                    .SelectMany(row => context.Products.AsNoTracking().Where(product => product.Id == row.Item.ProductId).DefaultIfEmpty(),
                        (row, product) => new RecipeOverviewIngredientReadItem(
                            Guid.Empty, row.Item.Amount, ProductId: null, ProductName: null,
                            product != null && (product.UserId == viewer || product.Visibility == Visibility.Public)
                                ? product.BaseUnit.ToString() : null,
                            product != null ? product.BaseAmount : null,
                            product != null ? product.CaloriesPerBase : null,
                            product != null ? product.ProteinsPerBase : null,
                            product != null ? product.FatsPerBase : null,
                            product != null ? product.CarbsPerBase : null,
                            product != null ? product.FiberPerBase : null,
                            product != null ? product.AlcoholPerBase : null,
                            NestedRecipeId: null, NestedRecipeName: null,
                            row.Item.NestedRecipe != null ? row.Item.NestedRecipe.Servings : null,
                            row.Item.NestedRecipe != null ? row.Item.NestedRecipe.TotalCalories : null,
                            row.Item.NestedRecipe != null ? row.Item.NestedRecipe.TotalProteins : null,
                            row.Item.NestedRecipe != null ? row.Item.NestedRecipe.TotalFats : null,
                            row.Item.NestedRecipe != null ? row.Item.NestedRecipe.TotalCarbs : null,
                            row.Item.NestedRecipe != null ? row.Item.NestedRecipe.TotalFiber : null,
                            row.Item.NestedRecipe != null ? row.Item.NestedRecipe.TotalAlcohol : null,
                            ProductIsAccessible: true, NestedRecipeIsAccessible: true) {
                                UnknownNutrients = (product != null ? product.UnknownNutrients : ProductNutrient.None)
                                    | (row.Item.NestedRecipe != null ? row.Item.NestedRecipe.UnknownNutrients : ProductNutrient.None)
                                    | (row.Item.TextName != null ? ProductNutrientFields.All : ProductNutrient.None),
                                NestedRecipeMissingIngredientCount = row.Item.NestedRecipe != null ? row.Item.NestedRecipe.MissingIngredientCount : 0,
                            })
                    .ToList(),
            });

    private async Task<IReadOnlyDictionary<Guid, double?>> ReadNestedMassesAsync(
        IEnumerable<RecipeOverviewReadRow> rows, UserId viewer, CancellationToken cancellationToken) {
        // Only unweighed recipes need a second pass over their ingredients.
        RecipeId[] ids = [.. rows.SelectMany(row => row.Steps).SelectMany(step => step.Ingredients)
            .Where(item => item.NestedRecipeIsAccessible && item.NestedRecipeId.HasValue && item.NestedRecipeTotalGrams is null)
            .Select(item => new RecipeId(item.NestedRecipeId!.Value)).Distinct()];
        if (ids.Length == 0) {
            return new Dictionary<Guid, double?>();
        }

        var ingredients = await CreateBaseQuery(viewer, includePublic: true).AsNoTracking()
            .Where(recipe => Enumerable.Contains(ids, recipe.Id))
            .SelectMany(recipe => recipe.Steps, (recipe, step) => new { recipe.Id, step })
            .SelectMany(row => row.step.Ingredients, (row, item) => new {
                row.Id,
                row.step.StepNumber,
                item.Position,
                item.Amount,
                Unit = context.Products.AsNoTracking()
                    .Where(product => product.Id == item.ProductId && (product.UserId == viewer || product.Visibility == Visibility.Public))
                    .Select(product => (MeasurementUnit?)product.BaseUnit).FirstOrDefault(),
            })
            .ToListAsync(cancellationToken);
        return ingredients.GroupBy(item => item.Id.Value).ToDictionary(group => group.Key, group =>
            RecipeServingRevision.TotalGrams(group.OrderBy(item => item.StepNumber).ThenBy(item => item.Position)
                .Select(item => (item.Amount, item.Unit?.ToString()))));
    }

    private static RecipeOverviewReadItem ToReadItem(RecipeOverviewReadRow row, UserId currentUserId,
        IReadOnlyDictionary<Guid, double?> nestedMasses, RecipePortionSuggestion? suggestion = null) {
        RecipeNutritionValues nutrition = GetEffectiveNutrition(row);
        var quality = FoodQualityScore.Calculate(
            nutrition.TotalCalories ?? 0,
            nutrition.TotalProteins ?? 0,
            nutrition.TotalFats ?? 0,
            nutrition.TotalCarbs ?? 0,
            nutrition.TotalFiber ?? 0,
            nutrition.TotalAlcohol ?? 0);
        bool isOwnedByCurrentUser = row.UserId == currentUserId;

        return new RecipeOverviewReadItem(
            row.Id,
            row.UserId,
            row.Name,
            row.Description,
            isOwnedByCurrentUser ? row.Comment : null,
            row.Category.ToCode(),
            row.ImageUrl,
            row.ImageAssetId,
            row.PrepTime,
            row.CookTime,
            row.Servings,
            nutrition.TotalCalories,
            nutrition.TotalProteins,
            nutrition.TotalFats,
            nutrition.TotalCarbs,
            nutrition.TotalFiber,
            nutrition.TotalAlcohol,
            row.IsNutritionAutoCalculated,
            row.ManualCalories,
            row.ManualProteins,
            row.ManualFats,
            row.ManualCarbs,
            row.ManualFiber,
            row.ManualAlcohol,
            row.Visibility,
            row.UsageCount,
            row.CreatedOnUtc,
            isOwnedByCurrentUser,
            quality.Score,
            quality.Grade.ToString().ToLowerInvariant(),
            SanitizeSteps(row.Steps, nestedMasses)) {
            Suggestion = suggestion,
            AuthorName = string.IsNullOrWhiteSpace(row.AuthorName) ? null : row.AuthorName.Trim(),
            CookedWeightGrams = row.CookedWeightGrams,
            IsPickerSummary = row.PickerIngredients is not null,
            IngredientWeightGrams = row.PickerIngredients is not null && row.CookedWeightGrams is null
                ? RecipeServingRevision.TotalGrams(row.PickerIngredients.Select(item => (item.Amount, item.ProductBaseUnit)))
                : null,
            LanguageConfirmed = row.LanguageConfirmed,
            Language = row.Language,
            MissingIngredientCount = row.IsNutritionAutoCalculated
                ? (int)Math.Min(int.MaxValue, row.Ingredients.Sum(ingredient => (long)ingredient.MissingIngredientCount))
                : 0,
            UnknownNutrients = row.IsNutritionAutoCalculated
                ? row.Ingredients.Aggregate(ProductNutrient.None, (mask, item) => mask | item.UnknownNutrients)
                : ProductNutrient.None,
            Images = row.Images,
        };
    }

    private static IReadOnlyList<RecipeOverviewStepReadItem> SanitizeSteps(
        IReadOnlyList<RecipeOverviewStepReadItem> steps, IReadOnlyDictionary<Guid, double?> nestedMasses) =>
        [.. steps.Select(step => step with {
            Ingredients = [.. step.Ingredients.Select(item => SanitizeIngredient(item, nestedMasses))],
        })];

    private static RecipeOverviewIngredientReadItem SanitizeIngredient(RecipeOverviewIngredientReadItem ingredient,
        IReadOnlyDictionary<Guid, double?> nestedMasses) =>
        ingredient with {
            NestedRecipeTotalGrams = ingredient.NestedRecipeIsAccessible && ingredient.NestedRecipeId is { } id
                ? ingredient.NestedRecipeTotalGrams ?? nestedMasses.GetValueOrDefault(id) : null,
            ProductMeasurementRevision = ingredient.ProductIsAccessible ? ingredient.ProductMeasurementRevision : null,
            UnknownNutrients = ingredient.ProductIsAccessible && ingredient.NestedRecipeIsAccessible ? ingredient.UnknownNutrients : ProductNutrient.None,
            ProductId = ingredient.ProductIsAccessible ? ingredient.ProductId : null,
            ProductName = ingredient.ProductIsAccessible ? ingredient.ProductName : null,
            ProductBaseUnit = ingredient.ProductIsAccessible ? ingredient.ProductBaseUnit : null,
            ProductBaseAmount = ingredient.ProductIsAccessible ? ingredient.ProductBaseAmount : null,
            ProductCaloriesPerBase = ingredient.ProductIsAccessible ? ingredient.ProductCaloriesPerBase : null,
            ProductProteinsPerBase = ingredient.ProductIsAccessible ? ingredient.ProductProteinsPerBase : null,
            ProductFatsPerBase = ingredient.ProductIsAccessible ? ingredient.ProductFatsPerBase : null,
            ProductCarbsPerBase = ingredient.ProductIsAccessible ? ingredient.ProductCarbsPerBase : null,
            ProductFiberPerBase = ingredient.ProductIsAccessible ? ingredient.ProductFiberPerBase : null,
            ProductAlcoholPerBase = ingredient.ProductIsAccessible ? ingredient.ProductAlcoholPerBase : null,
            NestedRecipeId = ingredient.NestedRecipeIsAccessible ? ingredient.NestedRecipeId : null,
            NestedRecipeName = ingredient.NestedRecipeIsAccessible ? ingredient.NestedRecipeName : null,
            NestedRecipeServings = ingredient.NestedRecipeIsAccessible ? ingredient.NestedRecipeServings : null,
            NestedRecipeTotalCalories = ingredient.NestedRecipeIsAccessible ? ingredient.NestedRecipeTotalCalories : null,
            NestedRecipeTotalProteins = ingredient.NestedRecipeIsAccessible ? ingredient.NestedRecipeTotalProteins : null,
            NestedRecipeTotalFats = ingredient.NestedRecipeIsAccessible ? ingredient.NestedRecipeTotalFats : null,
            NestedRecipeTotalCarbs = ingredient.NestedRecipeIsAccessible ? ingredient.NestedRecipeTotalCarbs : null,
            NestedRecipeTotalFiber = ingredient.NestedRecipeIsAccessible ? ingredient.NestedRecipeTotalFiber : null,
            NestedRecipeTotalAlcohol = ingredient.NestedRecipeIsAccessible ? ingredient.NestedRecipeTotalAlcohol : null,
        };

    private static RecipeNutritionValues GetEffectiveNutrition(RecipeOverviewReadRow row) {
        var stored = new RecipeNutritionValues(row.TotalCalories, row.TotalProteins, row.TotalFats,
            row.TotalCarbs, row.TotalFiber, row.TotalAlcohol);
        if (!row.IsNutritionAutoCalculated) {
            return RecipeNutritionPolicy.SelectManual(
                new RecipeNutritionValues(row.ManualCalories, row.ManualProteins, row.ManualFats,
                    row.ManualCarbs, row.ManualFiber, row.ManualAlcohol), stored);
        }
        return RecipeNutritionPolicy.Calculate(
            row.Ingredients.Select(ingredient => RecipeNutritionIngredient.FromStoredSources(
                ingredient.Amount, ingredient.ProductBaseAmount,
                new RecipeNutritionValues(ingredient.ProductCaloriesPerBase, ingredient.ProductProteinsPerBase, ingredient.ProductFatsPerBase,
                    ingredient.ProductCarbsPerBase, ingredient.ProductFiberPerBase, ingredient.ProductAlcoholPerBase),
                ingredient.NestedRecipeServings,
                new RecipeNutritionValues(ingredient.NestedRecipeTotalCalories, ingredient.NestedRecipeTotalProteins, ingredient.NestedRecipeTotalFats,
                    ingredient.NestedRecipeTotalCarbs, ingredient.NestedRecipeTotalFiber, ingredient.NestedRecipeTotalAlcohol))), stored,
            row.Ingredients.Any(ingredient => ingredient.UnknownNutrients != ProductNutrient.None || ingredient.NestedRecipeMissingIngredientCount > 0));
    }
    private static string EscapeLikePattern(string value) {
        return value
            .Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);
    }

    private sealed record RecipeOverviewReadRow(
        RecipeId Id,
        UserId UserId,
        string? AuthorName,
        string Language,
        bool LanguageConfirmed,
        string Name,
        string? Description,
        string? Comment,
        RecipeCategory Category,
        string? ImageUrl,
        ImageAssetId? ImageAssetId,
        int? PrepTime,
        int? CookTime,
        int Servings,
        double? CookedWeightGrams,
        double? TotalCalories,
        double? TotalProteins,
        double? TotalFats,
        double? TotalCarbs,
        double? TotalFiber,
        double? TotalAlcohol,
        bool IsNutritionAutoCalculated,
        double? ManualCalories,
        double? ManualProteins,
        double? ManualFats,
        double? ManualCarbs,
        double? ManualFiber,
        double? ManualAlcohol,
        Visibility Visibility,
        int UsageCount,
        DateTime CreatedOnUtc,
        IReadOnlyList<RecipeOverviewStepReadItem> Steps, IReadOnlyList<RecipeImageReadItem> Images) {
        public IReadOnlyList<RecipeOverviewIngredientReadItem>? PickerIngredients { get; init; }
        public IEnumerable<RecipeOverviewIngredientReadItem> Ingredients => PickerIngredients ?? Steps.SelectMany(step => step.Ingredients);
    }

}
