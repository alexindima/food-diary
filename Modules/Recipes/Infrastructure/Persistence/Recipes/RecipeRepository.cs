using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace FoodDiary.Modules.Recipes.Infrastructure.Persistence.Recipes;

public sealed class RecipeRepository(RecipesDbContext context, IProductSnapshotReadService productSnapshots, IRecipeUsageQuery usageQuery, Func<CancellationToken, Task>? synchronizeTransactionAsync = null) : IRecipeRepository {
    public async Task<Recipe> AddAsync(Recipe recipe, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        await context.Recipes.AddAsync(recipe, cancellationToken);
        await LoadNestedRecipesAsync(recipe, cancellationToken);
        await LoadProductSnapshotsAsync(recipe, cancellationToken);
        return recipe;
    }

    private async Task LoadNestedRecipesAsync(Recipe recipe, CancellationToken cancellationToken) {
        RecipeId[] nestedIds = [.. recipe.Steps.SelectMany(step => step.Ingredients)
            .Where(ingredient => ingredient.NestedRecipeId.HasValue)
            .Select(ingredient => ingredient.NestedRecipeId!.Value).Distinct()];
        if (nestedIds.Length > 0) {
            await context.Recipes.Where(nested => Enumerable.Contains(nestedIds, nested.Id))
                .AsSplitQuery().Include(nested => nested.Steps).ThenInclude(step => step.Ingredients)
                .LoadAsync(cancellationToken);
        }
    }

    private static IQueryable<Recipe> IncludeStepsAndIngredients(IQueryable<Recipe> query) =>
        query.AsSplitQuery()
            .Include(r => r.Steps)
            .ThenInclude(s => s.Ingredients)
            .ThenInclude(i => i.NestedRecipe)
            .ThenInclude(nested => nested!.Steps)
            .ThenInclude(step => step.Ingredients);

    public async Task<Recipe?> GetByIdAsync(
        RecipeId id,
        UserId userId,
        bool includePublic = true,
        bool includeSteps = false,
        bool asTracking = false,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        IQueryable<Recipe> query = context.Recipes;

        if (!asTracking) {
            query = query.AsNoTracking();
        }

        if (includeSteps) {
            query = IncludeStepsAndIngredients(query);
        }

        Recipe? recipe = await query.FirstOrDefaultAsync(
            r => r.Id == id && (includePublic
                ? r.UserId == userId || r.Visibility == Visibility.Public
                : r.UserId == userId),
            cancellationToken);
        if (includeSteps && recipe is not null) { await LoadProductSnapshotsAsync(recipe, cancellationToken); }
        return recipe;
    }

    public async Task<Recipe?> GetByIdForUpdateAsync(
        RecipeId id,
        UserId userId,
        bool includePublic = false,
        bool includeSteps = false,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        if (!context.Database.IsRelational() || context.Database.CurrentTransaction is null) {
            return await GetByIdAsync(
                id,
                userId,
                includePublic,
                includeSteps,
                asTracking: true,
                cancellationToken);
        }

        IQueryable<Recipe> query = context.Recipes.FromSql(
            $"SELECT *, xmin FROM \"Recipes\" WHERE \"Id\" = {id.Value} FOR UPDATE");
        if (includeSteps) {
            query = IncludeStepsAndIngredients(query);
        }

        Recipe? result = await query.FirstOrDefaultAsync(
            recipe => recipe.UserId == userId || (includePublic && recipe.Visibility == Visibility.Public),
            cancellationToken);
        if (includeSteps && result is not null) { await LoadProductSnapshotsAsync(result, cancellationToken); }
        return result;
    }

    private async Task LoadProductSnapshotsAsync(Recipe recipe, CancellationToken cancellationToken) {
        // Only direct children can contribute a complete gram mass. A nested ingredient
        // inside the child makes its mass unknown, so this is deliberately not recursive.
        RecipeIngredient[] direct = [.. recipe.Steps.SelectMany(step => step.Ingredients)];
        RecipeIngredient[] ingredients = [.. direct, .. direct.Select(item => item.NestedRecipe).OfType<Recipe>()
            .Distinct().SelectMany(nested => nested.Steps).SelectMany(step => step.Ingredients)];
        ProductId[] ids = [.. ingredients.Where(ingredient => ingredient.ProductId.HasValue)
            .Select(ingredient => ingredient.ProductId!.Value).Distinct()];
        if (ids.Length == 0) { return; }
        IReadOnlyDictionary<ProductId, ProductSnapshotReadModel> snapshots = await productSnapshots.GetByIdsAsync(
            ids, cancellationToken);
        var products = snapshots.ToDictionary(pair => pair.Key,
            pair => new RecipeIngredientProductSnapshot(pair.Value.Id, pair.Value.Name, pair.Value.BaseUnit,
                pair.Value.BaseAmount, pair.Value.CaloriesPerBase, pair.Value.ProteinsPerBase, pair.Value.FatsPerBase,
                pair.Value.CarbsPerBase, pair.Value.FiberPerBase, pair.Value.AlcoholPerBase, pair.Value.Visibility, pair.Value.Category) {
                OwnerUserId = pair.Value.OwnerUserId,
                MeasurementRevision = pair.Value.MeasurementRevision,
                UnknownNutrients = pair.Value.UnknownNutrients,
            });
        foreach (RecipeIngredient ingredient in ingredients) {
            ingredient.SetProductSnapshot(ingredient.ProductId is { } id ? products.GetValueOrDefault(id) : null);
        }
    }

    public async Task UpdateAsync(Recipe recipe, CancellationToken cancellationToken = default) {
        context.Recipes.Update(recipe);
        // Track replacement steps before loading nested recipes so fixup precedes nutrition calculation.
        context.ChangeTracker.DetectChanges();
        await LoadNestedRecipesAsync(recipe, cancellationToken);
    }

    public async Task DeleteAsync(Recipe recipe, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        Recipe? tracked = await context.Recipes.FindAsync([recipe.Id], cancellationToken);
        if (tracked is not null) {
            context.Recipes.Remove(tracked);
        }
    }

    public async Task UpdateNutritionAsync(Recipe recipe, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        EntityEntry<Recipe> entry = context.Entry(recipe);
        if (entry.State == EntityState.Detached) {
            Recipe existing = await context.Recipes
                .FirstOrDefaultAsync(r => r.Id == recipe.Id, cancellationToken) ?? throw new DbUpdateConcurrencyException($"Recipe '{recipe.Id.Value}' was not found while updating nutrition.");
            entry = context.Entry(existing);
            entry.CurrentValues.SetValues(recipe);
        }

        entry.Property(r => r.MissingIngredientCount).IsModified = true;
        entry.Property(r => r.UnknownNutrients).IsModified = true;
        entry.Property(r => r.TotalCalories).IsModified = true;
        entry.Property(r => r.TotalProteins).IsModified = true;
        entry.Property(r => r.TotalFats).IsModified = true;
        entry.Property(r => r.TotalCarbs).IsModified = true;
        entry.Property(r => r.TotalFiber).IsModified = true;
        entry.Property(r => r.TotalAlcohol).IsModified = true;
        await Task.CompletedTask;
    }

    public async Task<IReadOnlyDictionary<RecipeId, Recipe>> GetByIdsAsync(
        IEnumerable<RecipeId> ids,
        UserId userId,
        bool includePublic = true,
        CancellationToken cancellationToken = default) {
        var recipeIds = ids.Distinct().ToList();
        if (recipeIds.Count == 0) {
            return new Dictionary<RecipeId, Recipe>();
        }

        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        IQueryable<Recipe> query = context.Recipes.AsNoTracking();
        query = query.Where(r => recipeIds.Contains(r.Id) && (includePublic
            ? r.UserId == userId || r.Visibility == Visibility.Public
            : r.UserId == userId));

        List<Recipe> recipes = await query.ToListAsync(cancellationToken);
        return recipes.ToDictionary(r => r.Id);
    }

    public async Task<int> GetUsageCountAsync(
        RecipeId id,
        UserId userId,
        bool includePublic = true,
        CancellationToken cancellationToken = default) =>
        await usageQuery.GetUsageCountAsync(id, userId, includePublic, cancellationToken);

}
