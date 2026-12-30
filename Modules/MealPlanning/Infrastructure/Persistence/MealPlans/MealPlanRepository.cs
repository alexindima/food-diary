using System.Linq.Expressions;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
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
        // Keep the catalog identity and ordering, but filter and display the same copy the card opens.
        var query = plans.AsNoTracking()
            .Where(plan => (plan.UserId == userId || plan.IsCurated) &&
                (!isCurated.HasValue || plan.IsCurated == isCurated.Value))
            .LeftJoin(plans.AsNoTracking().Where(copy => copy.UserId == userId && copy.SourcePlanId != null),
                plan => (MealPlanId?)plan.Id, copy => copy.SourcePlanId, (plan, copy) => new { Plan = plan, Copy = copy })
            .Join(plans.AsNoTracking(), row => row.Plan.IsCurated && row.Copy != null ? row.Copy.Id : row.Plan.Id,
                content => content.Id, (row, content) => new { row.Plan, Content = content })
            .Where(row => !dietType.HasValue || row.Content.DietType == dietType.Value);
        int total = await query.CountAsync(cancellationToken);
        var rows = await query
            .OrderByDescending(row => row.Plan.IsCurated)
            .ThenByDescending(row => row.Plan.CreatedOnUtc)
            .ThenByDescending(row => row.Plan.Id)
            .Skip((normalizedPage - 1) * normalizedLimit)
            .Take(normalizedLimit)
            .Select(row => new {
                row.Plan.Id,
                row.Content.Name,
                row.Content.Description,
                row.Content.DietType,
                row.Content.DurationDays,
                row.Content.TargetCaloriesPerDay,
                row.Plan.IsCurated,
                row.Plan.SourcePlanId,
                SavedPlanId = row.Content.IsCurated ? (MealPlanId?)null : row.Content.Id,
                row.Content.StartDate,
                ScheduleModified = row.Content.ModifiedOnUtc,
                Days = row.Content.Days.OrderBy(day => day.DayNumber).Select(day => new {
                    day.Id,
                    Meals = day.Meals.OrderBy(meal => meal.MealType).ThenBy(meal => meal.Id)
                        .Select(meal => new { meal.MealType, meal.RecipeId, meal.Servings }).ToList(),
                }).ToList(),
            })
            .AsSingleQuery()
            .ToListAsync(cancellationToken);
        RecipeId[] ids = [.. rows.SelectMany(row => row.Days).SelectMany(day => day.Meals).Select(meal => meal.RecipeId).Distinct()];
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> recipes =
            await composition.GetCardRecipesAsync(ids, userId, cancellationToken);
        ILookup<MealPlanDayId, CardProduct> productsByDay = await GetCardProductsAsync(
            [.. rows.Where(row => row.SavedPlanId.HasValue).Select(row => row.SavedPlanId!.Value).Distinct()], userId, cancellationToken);
        var items = new List<MealPlanSummaryReadModel>(rows.Count);
        foreach (var row in rows) {
            var meals = row.Days.SelectMany(day => day.Meals).ToArray();
            CardProduct[] products = [.. row.Days.SelectMany(day => productsByDay[day.Id])];
            // Products accompanying a recipe or one another share the same meal slot.
            int[] counts = [.. row.Days.Select(day => day.Meals.Count + productsByDay[day.Id]
                .Select(item => item.MealType).Except(day.Meals.Select(meal => meal.MealType)).Count()).Distinct()];
            bool complete = row.Days.Count == row.DurationDays && counts.All(count => count > 0)
                && products.All(item => item.Snapshot is not null);
            double? totalCalories = complete ? 0 : null;
            string? image = null;
            foreach (var meal in meals) {
                MealPlanRecipeSnapshot? recipe = recipes.GetValueOrDefault(meal.RecipeId);
                if (string.IsNullOrWhiteSpace(image)) { image = recipe?.ImageUrl; }
                totalCalories += recipe?.TotalCalories is { } calories
                    ? Math.Round(calories * ((double)meal.Servings / Math.Max(1, recipe.Servings)), 1, MidpointRounding.ToEven)
                    : null;
            }
            foreach (CardProduct item in products) {
                totalCalories += item.Snapshot?.Scale(item.Snapshot.Calories, item.Amount);
            }
            items.Add(new MealPlanSummaryReadModel(row.Id.Value, row.Name, row.Description, row.DietType.ToString(),
                row.DurationDays, row.TargetCaloriesPerDay, row.IsCurated, meals.Select(meal => meal.RecipeId).Distinct().Count()) {
                SourcePlanId = row.SourcePlanId?.Value,
                SavedPlanId = row.SavedPlanId?.Value,
                StartDate = row.StartDate,
                ScheduleRevision = MealPlanScheduleRevision.Compute(row.SavedPlanId?.Value ?? row.Id.Value, row.StartDate, row.ScheduleModified),
                AverageCaloriesPerDay = totalCalories.HasValue
                    ? Math.Round(totalCalories.Value / row.DurationDays, 1, MidpointRounding.ToEven) : null,
                CoverImageUrl = image,
                TotalProducts = products.Where(item => item.Snapshot is not null).Select(item => item.Snapshot!.Id).Distinct().Count(),
                MealsPerDay = complete && counts.Length == 1 ? counts[0] : null,
            });
        }
        return (items, total);
    }

    private sealed record CardProduct(MealPlanDayId DayId, MealType MealType, double Amount, MealPlanProductSnapshot? Snapshot);

    private async Task<ILookup<MealPlanDayId, CardProduct>> GetCardProductsAsync(
        MealPlanId[] ids, UserId userId, CancellationToken cancellationToken) {
        if (ids.Length == 0) { return Array.Empty<CardProduct>().ToLookup(item => item.DayId); }
        // Fetch one bounded page of product references separately to avoid a meal/product cross join.
        var rows = await plans.AsNoTracking().Where(plan => plan.UserId == userId && Enumerable.Contains(ids, plan.Id))
            .SelectMany(plan => plan.Days).SelectMany(day => day.Products)
            .OrderBy(item => item.MealType).ThenBy(item => item.Id)
            .Select(item => new { item.MealPlanDayId, item.MealType, item.Amount, item.ProductId })
            .ToListAsync(cancellationToken);
        IReadOnlyDictionary<Guid, MealPlanProductSnapshot> visible = await composition.GetVisibleProductsAsync(
            [.. rows.Select(item => item.ProductId.Value).Distinct()], userId, cancellationToken);
        return rows.ToLookup(item => item.MealPlanDayId, item => new CardProduct(
            item.MealPlanDayId, item.MealType, item.Amount, visible.GetValueOrDefault(item.ProductId.Value)));
    }

    public Task<MealPlan> AddAsync(MealPlan plan, CancellationToken cancellationToken = default) {
        plans.Add(plan);
        return Task.FromResult(plan);
    }

    public async Task<string?> GetActiveScheduleRevisionAsync(UserId owner, CancellationToken cancellationToken) {
        var active = await plans.AsNoTracking()
            .Where(plan => plan.UserId == owner && !plan.IsCurated && plan.StartDate != null)
            .Select(plan => new { plan.Id, plan.StartDate, plan.ModifiedOnUtc })
            .SingleOrDefaultAsync(cancellationToken);
        return active is null ? null : MealPlanScheduleRevision.Compute(active.Id.Value, active.StartDate, active.ModifiedOnUtc);
    }

    public async Task<MealPlan?> GetPersonalAsync(
        MealPlanId id, UserId owner, bool bySource, bool includeDays, CancellationToken cancellationToken) {
        IQueryable<MealPlan> query = plans.AsTracking().Where(plan => plan.UserId == owner && !plan.IsCurated);
        query = bySource ? query.Where(plan => plan.SourcePlanId == id) : query.Where(plan => plan.Id == id);
        if (includeDays) {
            query = query.Include(plan => plan.Days).ThenInclude(day => day.Meals)
                .Include(plan => plan.Days).ThenInclude(day => day.Products).AsSplitQuery();
        }
        MealPlan? plan = await query.SingleOrDefaultAsync(cancellationToken);
        if (plan is not null && includeDays) {
            await LoadVisibleRecipesAsync(plan, owner, cancellationToken);
            await LoadProductsAsync(plan.Days, owner, cancellationToken);
        }
        return plan;
    }

    // Release the partial unique index before staging the new date. Both changes commit together.
    public async Task FinishOtherAsync(UserId owner, MealPlanId selected, CancellationToken cancellationToken) {
        await plans.Where(plan => plan.UserId == owner && plan.Id != selected && plan.StartDate != null)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(plan => plan.StartDate, (DateOnly?)null)
                .SetProperty(plan => plan.ModifiedOnUtc, DateTime.UtcNow), cancellationToken);
    }

    public async Task<PersonalPlanDeleteResult> DeletePersonalAsync(
        MealPlanId id, UserId userId, string expectedScheduleRevision, CancellationToken cancellationToken = default) {
        MealPlan? plan = await GetPersonalAsync(id, userId, bySource: false, includeDays: false, cancellationToken);
        if (plan is null) {
            return PersonalPlanDeleteResult.NotFound;
        }
        // "none" describes this copy, even if another plan is currently active.
        string current = MealPlanScheduleRevision.Compute(plan.Id.Value, plan.StartDate, plan.ModifiedOnUtc) ?? MealPlanScheduleRevision.None;
        if (!string.Equals(current, expectedScheduleRevision, StringComparison.Ordinal)) {
            return PersonalPlanDeleteResult.ScheduleConflict;
        }

        cancellationToken.ThrowIfCancellationRequested();
        plans.Remove(plan);
        return PersonalPlanDeleteResult.Deleted;
    }

    public async Task<MealPlan?> GetByIdAsync(
        MealPlanId id,
        bool includeDays = false,
        CancellationToken cancellationToken = default) {
        IQueryable<MealPlan> query = plans.AsNoTracking();

        if (includeDays) {
            query = query
                .Include(p => p.Days).ThenInclude(d => d.Meals)
                .Include(p => p.Days).ThenInclude(d => d.Products)
                .AsSplitQuery();
        }

        MealPlan? result = await query.FirstOrDefaultAsync(p => p.Id == id, cancellationToken);
        if (includeDays && result is not null) { await LoadSnapshotsAsync(result, result.UserId, cancellationToken); }
        return result;
    }

    public async Task<MealPlan?> GetCuratedForAdoptionAsync(
        MealPlanId id,
        UserId viewerId,
        CancellationToken cancellationToken = default) {
        MealPlan? plan = await plans.AsNoTracking().Where(item => item.Id == id && item.IsCurated)
            .Include(item => item.Days).ThenInclude(day => day.Meals).AsSingleQuery()
            .SingleOrDefaultAsync(cancellationToken);
        if (plan is not null) {
            await LoadVisibleRecipesAsync(plan, viewerId, cancellationToken);
        }
        return plan;
    }

    private async Task LoadVisibleRecipesAsync(MealPlan plan, UserId viewerId, CancellationToken cancellationToken) {
        MealPlanMeal[] meals = [.. plan.Days.SelectMany(day => day.Meals)];
        RecipeId[] ids = [.. meals.Select(meal => meal.RecipeId).Distinct()];
        IReadOnlyDictionary<RecipeId, MealPlanRecipeSnapshot> recipes =
            await composition.GetVisibleRecipeSummariesAsync(ids, viewerId, cancellationToken);
        foreach (MealPlanMeal meal in meals) {
            meal.SetRecipeSnapshot(recipes.GetValueOrDefault(meal.RecipeId));
        }
    }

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

    public async Task<MealPlan?> GetShoppingDaysAsync(
        MealPlanId id, UserId userId, int firstDay, int lastDay, CancellationToken cancellationToken) {
        MealPlan? plan = await plans.AsNoTracking()
            .Where(plan => plan.Id == id && (plan.IsCurated || plan.UserId == userId))
            .Include(plan => plan.Days.Where(day => day.DayNumber >= firstDay && day.DayNumber <= lastDay))
            .ThenInclude(day => day.Meals)
            .Include(plan => plan.Days.Where(day => day.DayNumber >= firstDay && day.DayNumber <= lastDay))
            .ThenInclude(day => day.Products).AsSplitQuery().SingleOrDefaultAsync(cancellationToken);
        if (plan is not null) {
            await LoadSnapshotsAsync(plan, userId, cancellationToken);
        }
        return plan;
    }

    public Task<MealPlanReadModel?> GetReadModelByIdAsync(
        MealPlanId id, UserId? viewerId, CancellationToken cancellationToken = default) =>
        composition.GetReadModelByIdAsync(id, viewerId, cancellationToken);

    public Task<MealPlanReadModel?> GetActiveReadModelAsync(UserId userId, CancellationToken cancellationToken = default) =>
        composition.GetActiveReadModelAsync(userId, cancellationToken);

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
        List<MealPlan> result = await plans
            .AsNoTracking()
            .Include(p => p.Days).ThenInclude(d => d.Meals)
            .Include(p => p.Days).ThenInclude(d => d.Products)
            .Where(p => p.UserId == userId)
            .OrderByDescending(p => p.CreatedOnUtc)
            .AsSplitQuery()
            .ToListAsync(cancellationToken);
        await LoadProductsAsync(result.SelectMany(plan => plan.Days), userId, cancellationToken);
        return result;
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
                .Count()) {
            TotalProducts = plan.Days.SelectMany(day => day.Products).Select(item => item.ProductId).Distinct().Count(),
        });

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
                .Include(plan => plan.Days).ThenInclude(day => day.Meals)
                .Include(plan => plan.Days).ThenInclude(day => day.Products)
                .AsSplitQuery();
        }

        MealPlan? result = await query.FirstOrDefaultAsync(plan => plan.Id == id, cancellationToken);
        if (includeDays && result is not null) { await LoadSnapshotsAsync(result, viewerId, cancellationToken); }
        return result;
    }

    private async Task LoadProductsAsync(IEnumerable<MealPlanDay> days, UserId viewerId, CancellationToken cancellationToken) {
        MealPlanProduct[] products = [.. days.SelectMany(day => day.Products)];
        if (products.Length == 0) { return; }
        IReadOnlyDictionary<Guid, MealPlanProductSnapshot> visible = await composition.GetVisibleProductsAsync(
            [.. products.Select(item => item.ProductId.Value).Distinct()], viewerId, cancellationToken);
        foreach (MealPlanProduct product in products) {
            product.SetProductSnapshot(visible.GetValueOrDefault(product.ProductId.Value));
        }
    }

    private async Task LoadSnapshotsAsync(MealPlan plan, UserId? viewerId, CancellationToken cancellationToken) {
        if (viewerId.HasValue) {
            await LoadProductsAsync(plan.Days, viewerId.Value, cancellationToken);
        }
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
