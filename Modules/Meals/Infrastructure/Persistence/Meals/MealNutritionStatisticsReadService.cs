using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;

public sealed class MealNutritionStatisticsReadService(DbSet<Meal> records, Func<CancellationToken, Task>? synchronizeTransactionAsync = null) : IMealNutritionStatisticsReadService {
    private const ProductNutrient BalanceNutrients = ProductNutrient.Calories | ProductNutrient.Proteins |
        ProductNutrient.Fats | ProductNutrient.Carbs;

    public async Task<Result<IReadOnlyList<MealNutritionStatisticsBucket>>> GetStatisticsAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        int quantizationDays,
        CancellationToken cancellationToken = default,
        TimeZoneInfo? timeZone = null) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        if (dateFrom > dateTo) {
            return Result.Failure<IReadOnlyList<MealNutritionStatisticsBucket>>(
                Errors.Validation.Invalid(nameof(dateFrom), "DateFrom must be earlier than DateTo"));
        }

        bool periodWithinLimit = timeZone is null
            ? TemporalRangePolicy.IsInstantPeriodWithinLimit(dateFrom, dateTo)
            : LocalCalendar.DateAt(NormalizeUtcInstant(dateTo), timeZone).DayNumber - LocalCalendar.DateAt(NormalizeUtcInstant(dateFrom), timeZone).DayNumber < TemporalRangePolicy.MaxPeriodDays;
        if (!periodWithinLimit) {
            return Result.Failure<IReadOnlyList<MealNutritionStatisticsBucket>>(
                Errors.Validation.Invalid(
                    nameof(dateTo),
                    $"The period must not exceed {TemporalRangePolicy.MaxPeriodDays} days."));
        }

        if (!TemporalRangePolicy.IsQuantizationValid(quantizationDays)) {
            return Result.Failure<IReadOnlyList<MealNutritionStatisticsBucket>>(
                Errors.Validation.Invalid(
                    nameof(quantizationDays),
                    $"Value must be between 1 and {TemporalRangePolicy.MaxQuantizationDays}."));
        }

        DateTime normalizedFrom = NormalizeUtcInstant(dateFrom);
        DateTime normalizedTo = NormalizeUtcInstant(dateTo);
        IReadOnlyList<(DateTime Start, DateTime End)> buckets = timeZone is null
            ? TemporalRangePolicy.BuildInstantBuckets(normalizedFrom, normalizedTo, quantizationDays)
            : LocalCalendar.BuildBuckets(normalizedFrom, normalizedTo, quantizationDays, timeZone);

        List<MealNutritionProjection> meals = await records
            .AsNoTracking()
            .Where(meal => meal.UserId == userId && meal.Date >= normalizedFrom && meal.Date <= normalizedTo)
            .Select(meal => new MealNutritionProjection(
                meal.Date,
                meal.TotalCalories,
                meal.TotalProteins,
                meal.TotalFats,
                meal.TotalCarbs,
                meal.TotalFiber,
                meal.MealType,
                // Explicit meal totals take precedence over incomplete ingredient snapshots.
                // A legacy line without stored values cannot be verified from today's product or recipe.
                meal.IsNutritionAutoCalculated && meal.Items.Any(item =>
                    (item.SnapshotUnknownNutrients & BalanceNutrients) != ProductNutrient.None ||
                    !item.SnapshotBaseAmount.HasValue || !item.SnapshotCaloriesPerBase.HasValue ||
                    !item.SnapshotProteinsPerBase.HasValue || !item.SnapshotFatsPerBase.HasValue ||
                    !item.SnapshotCarbsPerBase.HasValue)))
            .ToListAsync(cancellationToken);

        // Calendar buckets may be 23 or 25 hours; locate entries using the actual boundaries.
        // Preserve query order within each bucket so floating-point summation stays unchanged.
        DateTime[] bucketStarts = [.. buckets.Select(bucket => bucket.Start)];
        List<MealNutritionProjection>[] mealsByBucket = [.. buckets.Select(_ => new List<MealNutritionProjection>())];
        foreach (MealNutritionProjection meal in meals) {
            // PostgreSQL parameters lose fractional microseconds. Reapply the inclusive .NET
            // bounds before binary search, including ranges with no representable database instant.
            if (meal.Date < normalizedFrom || meal.Date > normalizedTo) {
                continue;
            }

            int bucketIndex = Array.BinarySearch(bucketStarts, meal.Date);
            if (bucketIndex < 0) {
                bucketIndex = ~bucketIndex - 1;
            }
            mealsByBucket[bucketIndex].Add(meal);
        }

        return Result.Success<IReadOnlyList<MealNutritionStatisticsBucket>>(
            [.. buckets.Select((bucket, index) => BuildBucket(bucket.Start, bucket.End, mealsByBucket[index], timeZone,
                includeMealDetails: quantizationDays == 1 && timeZone is not null))]);
    }

    private static MealNutritionStatisticsBucket BuildBucket(
        DateTime bucketStart,
        DateTime bucketEnd,
        IReadOnlyCollection<MealNutritionProjection> bucketMeals, TimeZoneInfo? timeZone, bool includeMealDetails) {
        if (bucketMeals.Count == 0) {
            return new MealNutritionStatisticsBucket(bucketStart, bucketEnd, 0, 0, 0, 0, 0);
        }

        double totalCalories = bucketMeals.Sum(meal => meal.TotalCalories);
        double totalProteins = bucketMeals.Sum(meal => meal.TotalProteins);
        double totalFats = bucketMeals.Sum(meal => meal.TotalFats);
        double totalCarbs = bucketMeals.Sum(meal => meal.TotalCarbs);
        double totalFiber = bucketMeals.Sum(meal => meal.TotalFiber);
        int effectiveDays = timeZone is null ? GetBucketDayCount(bucketStart, bucketEnd)
            : LocalCalendar.DateAt(bucketEnd, timeZone).DayNumber - LocalCalendar.DateAt(bucketStart, timeZone).DayNumber + 1;

        return new MealNutritionStatisticsBucket(
            bucketStart,
            bucketEnd,
            Math.Round(totalCalories, 2, MidpointRounding.ToEven),
            Math.Round(totalProteins / effectiveDays, 2, MidpointRounding.ToEven),
            Math.Round(totalFats / effectiveDays, 2, MidpointRounding.ToEven),
            Math.Round(totalCarbs / effectiveDays, 2, MidpointRounding.ToEven),
            Math.Round(totalFiber / effectiveDays, 2, MidpointRounding.ToEven),
            Math.Round(totalProteins, 2, MidpointRounding.ToEven),
            Math.Round(totalFats, 2, MidpointRounding.ToEven),
            Math.Round(totalCarbs, 2, MidpointRounding.ToEven),
            Math.Round(totalFiber, 2, MidpointRounding.ToEven),
            SumCalories(bucketMeals, MealType.Breakfast),
            SumCalories(bucketMeals, MealType.Lunch),
            SumCalories(bucketMeals, MealType.Dinner),
            SumCalories(bucketMeals, MealType.Snack),
            bucketMeals.Count,
            bucketMeals.Select(meal => timeZone is null ? DateOnly.FromDateTime(meal.Date) : LocalCalendar.DateAt(meal.Date, timeZone)).Distinct().Count(),
            SumCalories(bucketMeals, MealType.Other)) {
            Meals = includeMealDetails ? GetMealDetails(bucketMeals) : [],
            HasIncompleteCaloriesOrMacros = bucketMeals.Any(meal => meal.HasIncompleteCaloriesOrMacros),
        };
    }

    private static MealTypeNutritionTotals[] GetMealDetails(IEnumerable<MealNutritionProjection> meals) =>
        [.. meals.GroupBy(meal => meal.MealType ?? MealType.Other)
            .OrderBy(group => group.Key)
            .Select(group => new MealTypeNutritionTotals(
                group.Key.ToString(),
                group.Count(),
                Math.Round(group.Sum(meal => meal.TotalCalories), 2, MidpointRounding.ToEven),
                Math.Round(group.Sum(meal => meal.TotalProteins), 2, MidpointRounding.ToEven),
                Math.Round(group.Sum(meal => meal.TotalFats), 2, MidpointRounding.ToEven),
                Math.Round(group.Sum(meal => meal.TotalCarbs), 2, MidpointRounding.ToEven),
                Math.Round(group.Sum(meal => meal.TotalFiber), 2, MidpointRounding.ToEven)))];

    private static double SumCalories(IEnumerable<MealNutritionProjection> meals, MealType mealType) =>
        Math.Round(meals.Where(meal => (meal.MealType ?? MealType.Other) == mealType).Sum(meal => meal.TotalCalories), 2, MidpointRounding.ToEven);

    private static int GetBucketDayCount(DateTime bucketStart, DateTime bucketEnd) {
        double totalDays = (bucketEnd - bucketStart).TotalDays;
        return Math.Max(1, (int)Math.Ceiling(totalDays));
    }

    private static DateTime NormalizeUtcInstant(DateTime value) =>
        value.Kind switch {
            DateTimeKind.Utc => value,
            DateTimeKind.Local => value.ToUniversalTime(),
            _ => DateTime.SpecifyKind(value, DateTimeKind.Utc),
        };

    private sealed record MealNutritionProjection(
        DateTime Date,
        double TotalCalories,
        double TotalProteins,
        double TotalFats,
        double TotalCarbs,
        double TotalFiber,
        MealType? MealType,
        bool HasIncompleteCaloriesOrMacros);
}
