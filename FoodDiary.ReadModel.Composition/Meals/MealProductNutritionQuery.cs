using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Usda.Contracts.Models;
using FoodDiary.Modules.Usda.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Meals;

public sealed class MealProductNutritionQuery(ICompositionReadContext context) : IUsdaMealNutritionReadService {
    public async Task<IReadOnlyList<UsdaWeeklyPortion>> GetWeeklyPortionsAsync(
        UserId owner, DateTime startUtc, DateTime endUtc, int limit, CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(limit);
        // Start from meals so an unlinked, recipe-only or manual meal cannot disappear from coverage.
        return await (
            from meal in context.Meals.AsNoTracking()
            where meal.UserId == owner && meal.Date >= startUtc && meal.Date < endUtc
            from item in meal.Items.DefaultIfEmpty()
            orderby meal.Date, meal.Id, item!.Id
            select new UsdaWeeklyPortion(meal.Date, item == null ? 0 : item.Amount,
                item == null || item.ProductId == null || item.RecipeId != null || !meal.IsNutritionAutoCalculated
                    || item.SnapshotUnit != nameof(MeasurementUnit.G)
                    || meal.AiSessions.Any(session => session.Items.Any(ai => ai.Resolution != MealAiItemResolution.Rejected
                        && !meal.Items.Any(saved => saved.SourceAiItemId == ai.Id)))
                ? null
                : context.Products.AsNoTracking()
                    .Where(product => product.Id == item.ProductId && product.BaseUnit == MeasurementUnit.G
                        && product.MeasurementRevision == item.SnapshotProductRevision)
                    .Select(product => product.UsdaFdcId)
                    .FirstOrDefault()))
            .Take(limit)
            .ToListAsync(cancellationToken);
    }

    private static DateTime StartOfUtcDay(DateTime value) => DateTime.SpecifyKind(value.Date, DateTimeKind.Utc);
    private static DateTime EndOfUtcDay(DateTime value) => DateTime.SpecifyKind(TemporalRangePolicy.GetInclusiveDayEnd(value), DateTimeKind.Utc);
    public async Task<IReadOnlyList<UsdaMealProductNutritionReadModel>> GetForDateAsync(
        UserId userId,
        DateTime date,
        int limit,
        CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(limit);
        DateTime from = StartOfUtcDay(date);
        DateTime toInclusive = EndOfUtcDay(date);

        return await context.MealItems
            .AsNoTracking()
            .Where(item =>
                item.Meal.UserId == userId &&
                item.Meal.Date >= from &&
                item.Meal.Date <= toInclusive &&
                item.ProductId != null)
            .OrderBy(static item => item.Id)
            .Take(limit)
            .Select(item => new UsdaMealProductNutritionReadModel(
                item.Amount,
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId).Select(product => product.BaseUnit).Single(),
                context.Products.AsNoTracking().Where(product => product.Id == item.ProductId).Select(product => product.UsdaFdcId).Single()))
            .ToListAsync(cancellationToken);
    }
}
