using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using Microsoft.EntityFrameworkCore;
using UserId = FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids.UserId;

namespace FoodDiary.ReadModel.Composition.Meals;

public sealed class PlannedMealReader(ICompositionReadContext context) : IPlannedMealReader {
    public async Task<PlannedMealSource?> GetSourceAsync(
        UserId userId, Guid planMealId, DateOnly date, CancellationToken cancellationToken) {
        var sourceId = new MealPlanMealId(planMealId);
        var row = await (
            from plan in context.MealPlans.AsNoTracking()
            where plan.UserId == userId && plan.StartDate != null
            from day in plan.Days
            from meal in day.Meals
            where meal.Id == sourceId
            select new {
                plan.StartDate,
                day.DayNumber,
                meal.RecipeId,
                meal.MealType,
                AlreadyLogged = context.Meals.AsNoTracking().Any(entry => entry.UserId == userId &&
                    entry.SourcePlanDate == date && entry.SourcePlanMealId == planMealId),
            }).SingleOrDefaultAsync(cancellationToken);
        return row?.StartDate is { } start && date.DayNumber - start.DayNumber == row.DayNumber - 1
            ? new PlannedMealSource(row.RecipeId, row.MealType, row.AlreadyLogged)
            : null;
    }

    public async Task<PlannedProductSource?> GetProductSourceAsync(
        UserId userId, Guid planProductId, DateOnly date, CancellationToken cancellationToken) {
        var sourceId = new MealPlanProductId(planProductId);
        var row = await (
            from plan in context.MealPlans.AsNoTracking()
            where plan.UserId == userId && plan.StartDate != null
            from day in plan.Days
            from product in day.Products
            where product.Id == sourceId
            select new {
                plan.StartDate,
                day.DayNumber,
                product.ProductId,
                product.MealType,
                AlreadyLogged = context.Meals.AsNoTracking().Any(entry => entry.UserId == userId &&
                    entry.SourcePlanDate == date && entry.SourcePlanMealId == planProductId),
            }).SingleOrDefaultAsync(cancellationToken);
        return row?.StartDate is { } start && date.DayNumber - start.DayNumber == row.DayNumber - 1
            ? new PlannedProductSource(row.ProductId, row.MealType, row.AlreadyLogged)
            : null;
    }

    public async Task<IReadOnlyList<PlannedMealEntry>> GetEntriesAsync(
        UserId userId, DateOnly from, DateOnly to, int limit, CancellationToken cancellationToken) {
        return await context.Meals.AsNoTracking().AsSingleQuery()
            .Where(meal => meal.UserId == userId && meal.SourcePlanMealId != null &&
                meal.SourcePlanDate >= from && meal.SourcePlanDate <= to &&
                meal.Items.Any(item => item.RecipeId.HasValue))
            .OrderBy(meal => meal.SourcePlanDate).ThenBy(meal => meal.Id)
            .Take(limit)
            .Include(meal => meal.Items)
            .Select(meal => PlannedMealEntry.FromMeal(meal))
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<PlannedProductEntry>> GetProductEntriesAsync(
        UserId userId, DateOnly from, DateOnly to, int limit, CancellationToken cancellationToken) {
        return await context.Meals.AsNoTracking().AsSingleQuery()
            .Where(meal => meal.UserId == userId && meal.SourcePlanMealId != null &&
                meal.SourcePlanDate >= from && meal.SourcePlanDate <= to &&
                meal.Items.Any(item => item.ProductId.HasValue))
            .OrderBy(meal => meal.SourcePlanDate).ThenBy(meal => meal.Id)
            .Take(limit)
            .Include(meal => meal.Items)
            .Select(meal => PlannedProductEntry.FromMeal(meal))
            .ToListAsync(cancellationToken);
    }
}
