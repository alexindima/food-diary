using System.Linq.Expressions;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.MealPlanning.Infrastructure.Persistence.MealPlans;

internal sealed class MealPlanRepository(DbSet<MealPlan> plans, IMealPlanCompositionReader composition) : IMealPlanRepository, IMealPlanCatalogRepository {
    public async Task<IReadOnlyList<MealPlanSummaryReadModel>> GetPageAsync(int page, int limit, CancellationToken cancellationToken) =>
        await ProjectSummaryReadModels(plans.AsNoTracking().Where(plan => plan.UserId == null)
            .OrderByDescending(plan => plan.CreatedOnUtc).ThenBy(plan => plan.Id)
            .Skip((Math.Clamp(page, 1, 10_000) - 1) * Math.Clamp(limit, 1, 100)).Take(Math.Clamp(limit, 1, 100)))
            .ToListAsync(cancellationToken);

    public async Task<MealPlan?> GetForUpdateAsync(MealPlanId id, CancellationToken cancellationToken) =>
        await plans.Where(plan => plan.Id == id && plan.UserId == null)
            .Include(plan => plan.Days).ThenInclude(day => day.Meals).AsSplitQuery()
            .FirstOrDefaultAsync(cancellationToken);

    public async Task<(IReadOnlyList<MealPlanSummaryReadModel> Items, int Total)> GetPageSummaryReadModelsAsync(
        UserId userId, DietType? dietType, int page, int limit, bool? isCurated = null, CancellationToken cancellationToken = default) {
        int normalizedPage = Math.Clamp(page, 1, 10_000);
        int normalizedLimit = Math.Clamp(limit, 1, 100);
        IQueryable<MealPlan> query = plans.AsNoTracking().Where(plan =>
            (plan.UserId == userId || plan.IsCurated) && (!dietType.HasValue || plan.DietType == dietType.Value) &&
            (!isCurated.HasValue || plan.IsCurated == isCurated.Value));
        int total = await query.CountAsync(cancellationToken);
        List<MealPlanSummaryReadModel> items = await ProjectSummaryReadModels(query
                .OrderByDescending(plan => plan.IsCurated)
                .ThenByDescending(plan => plan.CreatedOnUtc)
                .ThenByDescending(plan => plan.Id)
                .Skip((normalizedPage - 1) * normalizedLimit)
                .Take(normalizedLimit))
            .ToListAsync(cancellationToken);
        return (items, total);
    }

    public Task<MealPlan> AddAsync(MealPlan plan, CancellationToken cancellationToken = default) {
        plans.Add(plan);
        return Task.FromResult(plan);
    }

    public async Task<bool> DeletePersonalAsync(MealPlanId id, UserId userId, CancellationToken cancellationToken = default) {
        MealPlan? plan = await plans.AsTracking()
            .FirstOrDefaultAsync(value => value.Id == id && value.UserId == userId && !value.IsCurated, cancellationToken);
        if (plan is null) {
            return false;
        }

        cancellationToken.ThrowIfCancellationRequested();
        plans.Remove(plan);
        return true;
    }

    public async Task<MealPlan?> GetByIdAsync(
        MealPlanId id,
        bool includeDays = false,
        CancellationToken cancellationToken = default) {
        IQueryable<MealPlan> query = plans.AsNoTracking();

        if (includeDays) {
            query = query
                .Include(p => p.Days)
                    .ThenInclude(d => d.Meals)
                .AsSplitQuery();
        }

        MealPlan? result = await query.FirstOrDefaultAsync(p => p.Id == id, cancellationToken);
        if (includeDays && result is not null) { await LoadRecipeSnapshotsAsync(result, result.UserId, cancellationToken); }
        return result;
    }

    public Task<MealPlan?> GetCuratedForAdoptionAsync(
        MealPlanId id,
        UserId viewerId,
        CancellationToken cancellationToken = default) =>
        GetFilteredByIdAsync(id, static plan => plan.IsCurated, viewerId, includeDays: true, cancellationToken);

    public Task<MealPlan?> GetAccessibleByIdAsync(
        MealPlanId id,
        UserId userId,
        bool includeDays = false,
        CancellationToken cancellationToken = default) =>
        GetFilteredByIdAsync(
            id,
            plan => plan.IsCurated || plan.UserId == userId,
            userId,
            includeDays,
            cancellationToken);

    public Task<MealPlanReadModel?> GetReadModelByIdAsync(
        MealPlanId id, UserId? viewerId, CancellationToken cancellationToken = default) =>
        composition.GetReadModelByIdAsync(id, viewerId, cancellationToken);

    public async Task<IReadOnlyList<MealPlan>> GetCuratedAsync(
        DietType? dietType = null,
        CancellationToken cancellationToken = default) {
        IQueryable<MealPlan> query = plans
            .AsNoTracking()
            .Include(p => p.Days)
                .ThenInclude(d => d.Meals)
            .Where(p => p.IsCurated)
            .AsSplitQuery();

        if (dietType.HasValue) {
            query = query.Where(p => p.DietType == dietType.Value);
        }

        return await query.OrderBy(p => p.DietType).ThenBy(p => p.Name).ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<MealPlanSummaryReadModel>> GetCuratedSummaryReadModelsAsync(
        DietType? dietType = null,
        CancellationToken cancellationToken = default) {
        IQueryable<MealPlan> query = plans
            .AsNoTracking()
            .Where(p => p.IsCurated);

        if (dietType.HasValue) {
            query = query.Where(p => p.DietType == dietType.Value);
        }

        return await ProjectSummaryReadModels(query
                .OrderBy(p => p.DietType)
                .ThenBy(p => p.Name))
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<MealPlan>> GetByUserAsync(
        UserId userId,
        CancellationToken cancellationToken = default) {
        return await plans
            .AsNoTracking()
            .Include(p => p.Days)
                .ThenInclude(d => d.Meals)
            .Where(p => p.UserId == userId)
            .OrderByDescending(p => p.CreatedOnUtc)
            .AsSplitQuery()
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<MealPlanSummaryReadModel>> GetByUserSummaryReadModelsAsync(
        UserId userId,
        CancellationToken cancellationToken = default) {
        return await ProjectSummaryReadModels(plans
                .AsNoTracking()
                .Where(p => p.UserId == userId)
                .OrderByDescending(p => p.CreatedOnUtc))
            .ToListAsync(cancellationToken);
    }

    private static IQueryable<MealPlanSummaryReadModel> ProjectSummaryReadModels(IQueryable<MealPlan> query) =>
        query.Select(plan => new MealPlanSummaryReadModel(
            plan.Id.Value,
            plan.Name,
            plan.Description,
            plan.DietType.ToString(),
            plan.DurationDays,
            plan.TargetCaloriesPerDay,
            plan.IsCurated,
            plan.Days
                .SelectMany(day => day.Meals)
                .Select(meal => meal.RecipeId)
                .Distinct()
                .Count()));

    private async Task<MealPlan?> GetFilteredByIdAsync(
        MealPlanId id,
        Expression<Func<MealPlan, bool>> accessPredicate,
        UserId viewerId,
        bool includeDays,
        CancellationToken cancellationToken) {
        IQueryable<MealPlan> query = plans
            .AsNoTracking()
            .Where(accessPredicate);

        if (includeDays) {
            query = query
                .Include(plan => plan.Days)
                    .ThenInclude(day => day.Meals)
                .AsSplitQuery();
        }

        MealPlan? result = await query.FirstOrDefaultAsync(plan => plan.Id == id, cancellationToken);
        if (includeDays && result is not null) { await LoadRecipeSnapshotsAsync(result, viewerId, cancellationToken); }
        return result;
    }

    private async Task LoadRecipeSnapshotsAsync(MealPlan plan, UserId? viewerId, CancellationToken cancellationToken) {
        MealPlanMeal[] meals = [.. plan.Days.SelectMany(day => day.Meals)];
        RecipeId[] ids = [.. meals.Select(meal => meal.RecipeId).Distinct()];
        if (ids.Length == 0) { return; }

        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> snapshots = await composition
            .GetRecipeSnapshotsAsync(ids, viewerId, cancellationToken);
        var budget = new MealPlanIngredientBudget();
        foreach (MealPlanMeal meal in meals) {
            cancellationToken.ThrowIfCancellationRequested();
            MealPlanRecipeSnapshot? snapshot = snapshots.GetValueOrDefault(meal.RecipeId);
            if (snapshot is not null && !budget.TryReserve(snapshot.Ingredients.Count)) {
                snapshot = snapshot with { Ingredients = [], IngredientStatus = RecipeIngredientStatus.GraphLimitExceeded };
            }
            meal.SetRecipeSnapshot(snapshot);
        }
    }
}
