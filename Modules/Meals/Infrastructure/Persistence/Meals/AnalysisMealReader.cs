using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;

internal sealed class AnalysisMealReader(DbSet<Meal> meals, Func<CancellationToken, Task> synchronize,
    IReadSnapshotExecutor snapshots) : IAnalysisMealReader {
    private const int MaxMeals = 100;
    private const int MaxFoods = 400;
    private const int MaxNameLength = 100;
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(10), MaximumQueries: 5);

    public Task<IReadOnlyList<AnalysisMeal>?> ReadAsync(UserId owner, DateTime startUtc, DateTime endUtc,
        CancellationToken cancellationToken) {
        if (startUtc.Kind != DateTimeKind.Utc || endUtc.Kind != DateTimeKind.Utc ||
            endUtc <= startUtc || endUtc - startUtc > TimeSpan.FromDays(8)) {
            throw new ArgumentException("Expected a bounded UTC analysis period.", nameof(endUtc));
        }

        return snapshots.ExecuteAsync(Budget, token => ReadPeriodAsync(owner, startUtc, endUtc, token), cancellationToken);
    }

    private async Task<IReadOnlyList<AnalysisMeal>?> ReadPeriodAsync(UserId owner, DateTime startUtc, DateTime endUtc,
        CancellationToken token) {
        await synchronize(token);
        IQueryable<Meal> period = meals.AsNoTracking()
            .Where(m => m.UserId == owner && m.Date >= startUtc && m.Date < endUtc);
        var rows = await period.OrderBy(m => m.Date).ThenBy(m => m.Id).Take(MaxMeals + 1)
            .Select(m => new {
                m.Id,
                m.Date,
                m.MealType,
                m.IsNutritionAutoCalculated,
                m.TotalCalories,
                m.TotalProteins,
                m.TotalFats,
                m.TotalCarbs,
                m.TotalFiber,
            }).ToListAsync(token);
        if (rows.Count > MaxMeals) {
            return null;
        }
        if (rows.Count == 0) {
            return [];
        }

        var saved = await period.SelectMany(m => m.Items).OrderBy(i => i.Id).Take(MaxFoods + 1)
            .Select(i => new {
                i.MealId,
                i.SourceAiItemId,
                i.Amount,
                i.SnapshotName,
                i.SnapshotUnit,
                i.SnapshotUnknownNutrients,
            }).ToListAsync(token);
        if (saved.Count > MaxFoods) {
            return null;
        }

        var recognized = await period.SelectMany(m => m.AiSessions).SelectMany(s => s.Items)
            .Where(i => i.Resolution != MealAiItemResolution.Rejected)
            .OrderBy(i => i.Id).Take(MaxFoods - saved.Count + 1)
            .Select(i => new { i.Session.MealId, i.Id, i.Amount, i.Unit, i.NameLocal, i.NameEn }).ToListAsync(token);
        if (saved.Count + recognized.Count > MaxFoods) {
            return null;
        }

        var items = saved.ToLookup(i => i.MealId);
        var candidates = recognized.ToLookup(i => i.MealId);
        var result = new List<AnalysisMeal>(rows.Count);
        foreach (var row in rows) {
            var foods = new List<AnalysisFood>();
            ProductNutrient unknown = ProductNutrient.None;
            foreach (var item in items[row.Id]) {
                unknown |= item.SnapshotUnknownNutrients;
                if (!string.IsNullOrWhiteSpace(item.SnapshotName)) {
                    foods.Add(new AnalysisFood(item.SnapshotName.Trim(), item.Amount, item.SnapshotUnit));
                }
            }
            foreach (var candidate in candidates[row.Id]) {
                if (!items[row.Id].Any(i => i.SourceAiItemId == candidate.Id)) {
                    string name = string.IsNullOrWhiteSpace(candidate.NameLocal) ? candidate.NameEn : candidate.NameLocal;
                    foods.Add(new AnalysisFood(name.Trim(), candidate.Amount, candidate.Unit));
                }
            }
            if (foods.Exists(f => f.Name.Length is 0 or > MaxNameLength || f.Unit?.Length > 32)) {
                return null;
            }
            result.Add(new AnalysisMeal(row.Date, row.MealType?.ToString(), Known(new AnalysisNutrients(
                row.TotalCalories, row.TotalProteins, row.TotalFats, row.TotalCarbs, row.TotalFiber),
                row.IsNutritionAutoCalculated ? unknown : ProductNutrient.None), foods));
        }
        return result;
    }

    private static AnalysisNutrients Known(AnalysisNutrients totals, ProductNutrient unknown) => new(
        unknown.HasFlag(ProductNutrient.Calories) ? null : totals.Calories,
        unknown.HasFlag(ProductNutrient.Proteins) ? null : totals.Protein,
        unknown.HasFlag(ProductNutrient.Fats) ? null : totals.Fat,
        unknown.HasFlag(ProductNutrient.Carbs) ? null : totals.Carbs,
        unknown.HasFlag(ProductNutrient.Fiber) ? null : totals.Fiber);
}
