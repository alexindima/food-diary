using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using Product = FoodDiary.Modules.Products.Contracts.Models.ProductSnapshotReadModel;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using System.Linq.Expressions;
using FoodDiary.Domain.Primitives;

namespace FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;

public sealed class MealRepository(
    DbSet<Meal> records,
    IProductSnapshotReadService products,
    IMealSourceSnapshotQuery sourceSnapshots,
    Func<CancellationToken, Task>? synchronizeTransactionAsync = null,
    TimeProvider? timeProvider = null) : IMealRepository {
    internal const int MaximumDiaryChildren = 10_000;
    private readonly TimeProvider _clock = timeProvider ?? TimeProvider.System;

    public async Task<IReadOnlyList<MealDaySummary>> GetDaySummariesAsync(
        UserId userId, IReadOnlyCollection<DateOnly> dates, TimeZoneInfo timeZone,
        CancellationToken cancellationToken = default) {
        if (dates.Count == 0) {
            return [];
        }
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        // A filtered page still shows unfiltered totals and completeness for every displayed day.
        IQueryable<Meal> meals = OnDates(records.AsNoTracking().Where(value => value.UserId == userId), dates, timeZone);
        IReadOnlyList<MealDaySummary> summaries = await meals.GroupBy(LocalDate(timeZone))
            .OrderByDescending(group => group.Key)
            .Select(MealDaySummaryProjection.Totals)
            .ToListAsync(cancellationToken);

        // Never multiply meal totals by joining ingredients into the sum. Distinct masks
        // bound this second query to at most 64 combinations per day, regardless of meal count.
        var incomplete = meals.Where(m => m.IsNutritionAutoCalculated)
            .SelectMany(m => m.Items, (meal, i) => new {
                meal.Date,
                Unknown = i.SnapshotBaseAmount == null ? ProductNutrientFields.All :
                    i.SnapshotUnknownNutrients |
                    (i.SnapshotCaloriesPerBase == null ? ProductNutrient.Calories : ProductNutrient.None) |
                    (i.SnapshotProteinsPerBase == null ? ProductNutrient.Proteins : ProductNutrient.None) |
                    (i.SnapshotFatsPerBase == null ? ProductNutrient.Fats : ProductNutrient.None) |
                    (i.SnapshotCarbsPerBase == null ? ProductNutrient.Carbs : ProductNutrient.None) |
                    (i.SnapshotFiberPerBase == null ? ProductNutrient.Fiber : ProductNutrient.None) |
                    (i.SnapshotAlcoholPerBase == null ? ProductNutrient.Alcohol : ProductNutrient.None),
            }).Where(row => row.Unknown != ProductNutrient.None);
        var daily = timeZone.HasIanaId
            ? incomplete.Select(row => new { Date = DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(row.Date, timeZone.Id)), row.Unknown })
            : incomplete.Select(row => new { Date = DateOnly.FromDateTime(row.Date.AddMinutes(timeZone.BaseUtcOffset.TotalMinutes)), row.Unknown });
        var flags = await daily.Distinct().ToListAsync(cancellationToken);
        ILookup<DateOnly, ProductNutrient> byDate = flags.ToLookup(row => row.Date, row => row.Unknown);
        return [.. summaries.Select(day => day with {
            UnknownNutrients = ProductNutrientFields.Format(byDate[day.Date].Aggregate(ProductNutrient.None, (left, right) => left | right)),
        })];
    }

    private static Expression<Func<Meal, DateOnly>> LocalDate(TimeZoneInfo timeZone) =>
        timeZone.HasIanaId
            ? meal => DateOnly.FromDateTime(TimeZoneInfo.ConvertTimeBySystemTimeZoneId(meal.Date, timeZone.Id))
            : meal => DateOnly.FromDateTime(meal.Date.AddMinutes(timeZone.BaseUtcOffset.TotalMinutes));

    private static IQueryable<Meal> OnDates(IQueryable<Meal> meals, IReadOnlyCollection<DateOnly> dates, TimeZoneInfo timeZone) {
        ParameterExpression meal = Expression.Parameter(typeof(Meal), "meal");
        MemberExpression timestamp = Expression.Property(meal, nameof(Meal.Date));
        Expression included = Expression.Constant(false);
        foreach (DateOnly date in dates.Distinct().Order()) {
            DateTime start = LocalCalendar.StartOfDayUtc(date, timeZone);
            DateTime end = LocalCalendar.StartOfDayUtc(date.AddDays(1), timeZone);
            Expression inDay = Expression.AndAlso(
                Expression.GreaterThanOrEqual(timestamp, Expression.Constant(start)),
                Expression.LessThan(timestamp, Expression.Constant(end)));
            included = Expression.OrElse(included, inDay);
        }
        return meals.Where(Expression.Lambda<Func<Meal, bool>>(included, meal));
    }

    private static DateTime StartOfUtcDay(DateTime value) =>
        DateTime.SpecifyKind(value.Date, DateTimeKind.Utc);

    private static DateTime EndOfUtcDay(DateTime value) =>
        DateTime.SpecifyKind(TemporalRangePolicy.GetInclusiveDayEnd(value), DateTimeKind.Utc);

    private static DateTime NormalizeUtcInstant(DateTime value) =>
        value.Kind switch {
            DateTimeKind.Utc => value,
            DateTimeKind.Local => value.ToUniversalTime(),
            _ => DateTime.SpecifyKind(value, DateTimeKind.Utc),
        };

    private static DateTime NormalizeInclusiveEndInstant(DateTime value) {
        DateTime utc = NormalizeUtcInstant(value);
        return utc.TimeOfDay == TimeSpan.Zero
            ? EndOfUtcDay(utc)
            : utc;
    }

    public async Task<Meal> AddAsync(Meal meal, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        await records.AddAsync(meal, cancellationToken);
        return meal;
    }

    public async Task UpdateAsync(Meal meal, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        records.Update(meal);
        await Task.CompletedTask;
    }

    public async Task DeleteAsync(Meal meal, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        Meal? tracked = await records.FindAsync([meal.Id], cancellationToken);
        if (tracked is not null) {
            records.Remove(tracked);
        }
    }

    public async Task<Meal?> GetRepeatSourceAsync(MealId id, UserId userId, CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }

        IQueryable<Meal> owned = records.AsNoTracking().Where(meal => meal.Id == id && meal.UserId == userId);
        var source = await IncludeMealGraph(owned)
            .Select(meal => new { Meal = meal, Version = EF.Property<uint>(meal, "xmin") })
            .SingleOrDefaultAsync(cancellationToken);
        if (source is null) {
            return null;
        }

        // Only the copy is saved, so EF would never check the source's xmin after loading its children.
        if (!await owned.AnyAsync(meal => EF.Property<uint>(meal, "xmin") == source.Version, cancellationToken)) {
            throw new DbUpdateConcurrencyException("The source meal changed while it was being copied.");
        }

        return source.Meal;
    }

    public async Task<Meal?> GetByIdAsync(
        MealId id,
        UserId userId,
        bool includeItems = false,
        bool asTracking = false,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        IQueryable<Meal> query = records;

        if (includeItems) {
            query = IncludeMealGraph(query);
        }

        if (!asTracking) {
            query = query.AsNoTracking();
        }

        return await query.FirstOrDefaultAsync(
            m => m.Id == id && m.UserId == userId,
            cancellationToken);
    }

    public async Task<(IReadOnlyList<Meal> Items, int TotalItems)> GetPagedAsync(
        UserId userId,
        int page,
        int limit,
        MealQueryFilters filters,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        int pageNumber = PaginationPolicy.NormalizePage(page);
        int pageSize = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1);

        IQueryable<Meal> filteredQuery = records
            .AsNoTracking()
            .Where(m => m.UserId == userId);

        filteredQuery = ApplyFilters(filteredQuery, filters);

        int totalItems = await filteredQuery.CountAsync(cancellationToken);
        int skip = (pageNumber - 1) * pageSize;

        IOrderedQueryable<Meal> itemsQuery = IncludeMealGraph(filteredQuery)
            .OrderByDescending(m => m.Date)
            .ThenByDescending(m => m.CreatedOnUtc)
            .ThenByDescending(m => m.Id);

        List<Meal> items = await itemsQuery
            .Skip(skip)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return (items, totalItems);
    }

    public async Task<(IReadOnlyList<MealProjectionReadModel> Items, int TotalItems)> GetPagedMealProjectionsAsync(
        UserId userId,
        int page,
        int limit,
        MealQueryFilters filters,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        int pageNumber = PaginationPolicy.NormalizePage(page);
        int pageSize = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1);

        IQueryable<Meal> filteredQuery = records
            .AsNoTracking()
            .Where(m => m.UserId == userId);

        filteredQuery = ApplyFilters(filteredQuery, filters);

        int totalItems = await filteredQuery.CountAsync(cancellationToken);
        int skip = (pageNumber - 1) * pageSize;

        List<Meal> meals = await IncludeMealGraph(filteredQuery)
            .OrderByDescending(m => m.Date)
            .ThenByDescending(m => m.CreatedOnUtc)
            .ThenByDescending(m => m.Id)
            .Skip(skip)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        IReadOnlyList<MealProjectionReadModel> projections = await ToMealProjectionReadModelsAsync(
            meals, userId, forDiary: false, cancellationToken);
        return (projections, totalItems);
    }

    public async Task<MealDiaryPage?> GetDiaryPageAsync(
        UserId userId, int page, int limit, MealQueryFilters filters, string? search, TimeZoneInfo? groupByDayZone,
        CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }

        IQueryable<Meal> query = ApplyFilters(records.AsNoTracking().Where(meal => meal.UserId == userId), filters);
        if (!string.IsNullOrWhiteSpace(search)) {
            string pattern = "%" + search.Trim().Replace("\\", "\\\\", StringComparison.Ordinal)
                .Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal) + "%";
            IReadOnlyList<(ProductId? ProductId, RecipeId? RecipeId)> legacy = await sourceSnapshots.GetMatchingLegacySourcesAsync(
                userId, pattern, PaginationPolicy.MaxCollectionSize + 1, cancellationToken);
            if (legacy.Count > PaginationPolicy.MaxCollectionSize) {
                return null;
            }
            ProductId[] productIds = [.. legacy.Where(row => row.ProductId.HasValue).Select(row => row.ProductId!.Value)];
            RecipeId[] recipeIds = [.. legacy.Where(row => row.RecipeId.HasValue).Select(row => row.RecipeId!.Value)];
            query = query.Where(meal =>
                EF.Functions.ILike(meal.Comment ?? "", pattern, "\\") ||
                meal.Items.Any(item => EF.Functions.ILike(item.SnapshotName ?? "", pattern, "\\") ||
                    (item.SnapshotName == null &&
                        ((item.ProductId.HasValue && Enumerable.Contains(productIds, item.ProductId.Value)) ||
                         (item.RecipeId.HasValue && Enumerable.Contains(recipeIds, item.RecipeId.Value))))) ||
                meal.AiSessions.Any(session => EF.Functions.ILike(session.Notes ?? "", pattern, "\\") ||
                    session.Items.Any(item => item.Resolution != MealAiItemResolution.Rejected &&
                        (EF.Functions.ILike(item.NameEn, pattern, "\\") ||
                         EF.Functions.ILike(item.NameLocal ?? "", pattern, "\\")))));
        }

        int pageSize = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1);
        int skip = (PaginationPolicy.NormalizePage(page) - 1) * pageSize;
        int total;
        List<DateOnly>? dates = null;
        if (groupByDayZone is not null) {
            DateOnly today = LocalCalendar.DateAt(_clock.GetUtcNow().UtcDateTime, groupByDayZone);
            IQueryable<DateOnly> days = query.Select(LocalDate(groupByDayZone));
            var counts = await days.Distinct().GroupBy(_ => 1)
                .Select(group => new { Total = group.Count(), Upcoming = group.Count(day => day > today) })
                .SingleOrDefaultAsync(cancellationToken);
            total = counts?.Total ?? 0;
            if (counts is null || skip >= total) {
                return new MealDiaryPage([], total);
            }
            // Only a page straddling today needs to fetch dates from both sections.
            dates = skip < counts.Upcoming
                ? await days.Where(day => day > today).Distinct().OrderBy(day => day)
                    .Skip(skip).Take(pageSize).ToListAsync(cancellationToken)
                : [];
            if (dates.Count < pageSize && counts.Upcoming < total) {
                dates.AddRange(await days.Where(day => day <= today).Distinct().OrderByDescending(day => day)
                    .Skip(Math.Max(0, skip - counts.Upcoming)).Take(pageSize - dates.Count).ToListAsync(cancellationToken));
            }
            query = OnDates(query, dates, groupByDayZone);
            skip = 0;
            pageSize = PaginationPolicy.MaxCollectionSize + 1;
        } else {
            total = await query.CountAsync(cancellationToken);
        }

        // Bound both the parent rows and their children before loading any graph.
        var rows = await query.OrderByDescending(meal => meal.Date).ThenByDescending(meal => meal.CreatedOnUtc)
            .ThenByDescending(meal => meal.Id).Skip(skip).Take(pageSize)
            .Select(meal => new {
                meal.Id,
                Children = meal.Items.Count + meal.AiSessions.Count + meal.AiSessions.Sum(session => session.Items.Count),
            }).ToListAsync(cancellationToken);
        if (rows.Count > PaginationPolicy.MaxCollectionSize || rows.Sum(row => row.Children) > MaximumDiaryChildren) {
            return null;
        }
        MealId[] ids = [.. rows.Select(row => row.Id)];
        List<Meal> meals = await IncludeMealGraph(records.AsNoTracking()
                .Where(meal => meal.UserId == userId && Enumerable.Contains(ids, meal.Id)))
            .OrderByDescending(meal => meal.Date).ThenByDescending(meal => meal.CreatedOnUtc)
            .ThenByDescending(meal => meal.Id).ToListAsync(cancellationToken);
        if (dates is { Count: > 1 } && groupByDayZone is not null) {
            // Restore the selected day order while preserving the deterministic order within each day.
            ILookup<DateOnly, Meal> byDay = meals.ToLookup(meal => LocalCalendar.DateAt(meal.Date, groupByDayZone));
            meals = [.. dates.SelectMany(day => byDay[day])];
        }
        return new MealDiaryPage(await ToMealProjectionReadModelsAsync(meals, userId, forDiary: true, cancellationToken), total);
    }

    public async Task<IReadOnlyDictionary<MealId, string>> GetRevisionsAsync(
        UserId userId, IReadOnlyCollection<MealId> mealIds, CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfGreaterThan(mealIds.Count, PaginationPolicy.MaxPageSize, nameof(mealIds));
        if (mealIds.Count == 0) {
            return new Dictionary<MealId, string>();
        }
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }

        // The caller pins the favorite page and these complete source graphs to one read snapshot.
        MealId[] ids = [.. mealIds.Distinct()];
        IQueryable<Meal> owned = records.AsNoTracking()
            .Where(meal => meal.UserId == userId && Enumerable.Contains(ids, meal.Id));
        int children = await owned.SumAsync(meal =>
            meal.Items.Count + meal.AiSessions.Count + meal.AiSessions.Sum(session => session.Items.Count), cancellationToken);
        if (children > MaximumDiaryChildren) {
            return new Dictionary<MealId, string>();
        }
        return await IncludeMealGraph(owned).ToDictionaryAsync(meal => meal.Id, meal => meal.GetEditRevision(), cancellationToken);
    }

    public async Task<MealSummaryReadModel?> GetSummaryAsync(MealId id, UserId userId, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await records.AsNoTracking()
            .Where(meal => meal.Id == id && meal.UserId == userId)
            .Select(meal => new MealSummaryReadModel(meal.Date, meal.MealType, meal.TotalCalories,
                meal.TotalProteins, meal.TotalFats, meal.TotalCarbs, meal.Items.Count))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<MealProjectionReadModel?> GetByIdMealProjectionAsync(
        MealId id,
        UserId userId,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        Meal? meal = await IncludeMealGraph(records.AsNoTracking())
            .Where(m => m.Id == id && m.UserId == userId)
            .FirstOrDefaultAsync(cancellationToken);

        if (meal is null) {
            return null;
        }

        return await ProjectSingleAsync(meal, cancellationToken);
    }

    public async Task<MealProjectionReadModel> ProjectStagedAsync(Meal meal, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await ProjectSingleAsync(meal, cancellationToken);
    }

    private async Task<MealProjectionReadModel> ProjectSingleAsync(Meal meal, CancellationToken cancellationToken) {
        IReadOnlyList<MealProjectionReadModel> projections = await ToMealProjectionReadModelsAsync(
            [meal], meal.UserId, forDiary: false, cancellationToken);
        return projections[0];
    }

    public async Task<int> GetCountAsync(
        UserId userId,
        MealQueryFilters filters,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        IQueryable<Meal> filteredQuery = records
            .AsNoTracking()
            .Where(m => m.UserId == userId);

        return await ApplyFilters(filteredQuery, filters)
            .CountAsync(cancellationToken);
    }

    private static IQueryable<Meal> ApplyFilters(IQueryable<Meal> query, MealQueryFilters filters) {
        if (filters.DateFrom.HasValue) {
            DateTime from = NormalizeUtcInstant(filters.DateFrom.Value);
            query = query.Where(m => m.Date >= from);
        }

        if (filters.DateTo.HasValue && filters.DateToExclusive) {
            DateTime end = NormalizeUtcInstant(filters.DateTo.Value);
            query = query.Where(m => m.Date < end);
        } else if (filters.DateTo.HasValue) {
            DateTime to = NormalizeInclusiveEndInstant(filters.DateTo.Value);
            query = query.Where(m => m.Date <= to);
        }

        if (filters.MealTypes is { Count: > 0 }) {
            query = query.Where(m => filters.MealTypes.Contains(m.MealType ?? MealType.Other));
        }

        if (filters.CaloriesFrom.HasValue || filters.CaloriesTo.HasValue) {
            // Mirror the diary card: a partial positive total is approximate, but an
            // incomplete automatic zero is unknown and cannot match a numeric range.
            query = query.Where(m => !m.IsNutritionAutoCalculated || m.TotalCalories != 0 ||
                !m.Items.Any(i => i.SnapshotBaseAmount == null || i.SnapshotCaloriesPerBase == null ||
                    (i.SnapshotUnknownNutrients & ProductNutrient.Calories) != ProductNutrient.None));
        }

        if (filters.CaloriesFrom.HasValue) {
            query = query.Where(m => (m.ManualCalories ?? m.TotalCalories) >= filters.CaloriesFrom.Value);
        }

        if (filters.CaloriesTo.HasValue) {
            query = query.Where(m => (m.ManualCalories ?? m.TotalCalories) <= filters.CaloriesTo.Value);
        }

        return ApplyPresenceFilters(query, filters);
    }

    private static IQueryable<Meal> ApplyPresenceFilters(IQueryable<Meal> query, MealQueryFilters filters) {
        if (filters.HasImage.HasValue) {
            query = filters.HasImage.Value
                ? query.Where(m => m.ImageUrl != null || m.ImageAssetId != null || m.AiSessions.Any(s => s.ImageAssetId != null))
                : query.Where(m => m.ImageUrl == null && m.ImageAssetId == null && !m.AiSessions.Any(s => s.ImageAssetId != null));
        }

        if (filters.HasAiSession.HasValue) {
            query = filters.HasAiSession.Value
                ? query.Where(m => m.AiSessions.Any())
                : query.Where(m => !m.AiSessions.Any());
        }

        return query;
    }

    internal static IQueryable<Meal> IncludeMealGraph(IQueryable<Meal> query) =>
        query
            .AsSplitQuery()
            .Include(m => m.Items)
            .Include(m => m.AiSessions)
            .ThenInclude(s => s.Items);

    public async Task<IReadOnlyList<Meal>> GetByPeriodAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        DateTime from = StartOfUtcDay(dateFrom);
        DateTime toInclusive = EndOfUtcDay(dateTo);

        return await IncludeMealGraph(records.AsNoTracking())
            .Where(m => m.UserId == userId && m.Date >= from && m.Date <= toInclusive)
            .OrderBy(m => m.Date)
            .ThenBy(m => m.CreatedOnUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<MealProjectionReadModel>> GetByPeriodMealProjectionsAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        IReadOnlyList<Meal> meals = await GetByPeriodAsync(userId, dateFrom, dateTo, cancellationToken);
        return await ToMealProjectionReadModelsAsync(meals, userId, forDiary: false, cancellationToken);
    }

    public async Task<IReadOnlyList<MealProjectionReadModel>> GetByPeriodMealProjectionsAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        int limit,
        bool dateToExclusive,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(limit);
        DateTime from = NormalizeUtcInstant(dateFrom);
        DateTime to = NormalizeUtcInstant(dateTo);

        IQueryable<Meal> inPeriod = records.AsNoTracking().Where(meal => meal.UserId == userId && meal.Date >= from);
        inPeriod = dateToExclusive ? inPeriod.Where(meal => meal.Date < to) : inPeriod.Where(meal => meal.Date <= to);
        List<Meal> meals = await IncludeMealGraph(inPeriod)
            .OrderBy(meal => meal.Date)
            .ThenBy(meal => meal.CreatedOnUtc)
            .Take(limit)
            .ToListAsync(cancellationToken);
        return await ToMealProjectionReadModelsAsync(meals, userId, forDiary: false, cancellationToken);
    }

    public async Task<IReadOnlyList<DateTime>> GetDistinctMealDatesAsync(
        UserId userId,
        DateTime dateFrom,
        DateTime dateTo,
        CancellationToken cancellationToken = default,
        TimeZoneInfo? timeZone = null) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        DateTime from = timeZone is null ? StartOfUtcDay(dateFrom) : dateFrom;
        DateTime toInclusive = timeZone is null ? EndOfUtcDay(dateTo) : dateTo;
        IQueryable<Meal> meals = records.AsNoTracking()
            .Where(m => m.UserId == userId && m.Date >= from && m.Date <= toInclusive);
        IQueryable<DateTime> dates = timeZone is null
            ? meals.Select(m => m.Date.Date)
            : meals.Select(m => TimeZoneInfo.ConvertTimeBySystemTimeZoneId(m.Date, timeZone.Id).Date);
        return await dates.Distinct().OrderByDescending(d => d)
            .ToListAsync(cancellationToken);
    }

    public async Task<int> GetTotalMealCountAsync(
        UserId userId,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        return await records
            .AsNoTracking()
            .CountAsync(m => m.UserId == userId, cancellationToken);
    }

    public async Task<IReadOnlyList<Meal>> GetWithItemsAndProductsAsync(
        UserId userId,
        DateTime date,
        CancellationToken cancellationToken = default) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }
        DateTime from = StartOfUtcDay(date);
        DateTime toInclusive = EndOfUtcDay(date);

        return await records
            .AsNoTracking()
            .AsSplitQuery()
            .Include(m => m.Items)
            .Where(m => m.UserId == userId && m.Date >= from && m.Date <= toInclusive)
            .ToListAsync(cancellationToken);
    }

    private async Task<IReadOnlyList<MealProjectionReadModel>> ToMealProjectionReadModelsAsync(
        IReadOnlyCollection<Meal> meals, UserId userId, bool forDiary,
        CancellationToken cancellationToken) {
        ImageAssetId[] imageAssetIds = [.. meals
            .SelectMany(static meal => meal.AiSessions)
            .Where(static session => session.ImageAssetId.HasValue)
            .Select(static session => session.ImageAssetId!.Value)
            .Distinct()];

        IReadOnlyDictionary<ImageAssetId, string> imageUrlsById = await sourceSnapshots.GetImageUrlsAsync(
            imageAssetIds, cancellationToken);

        RecipeId[] legacyRecipeIds = [.. meals
            .SelectMany(static meal => meal.Items)
            .Where(static item => item.RecipeId.HasValue && !item.HasNutritionSnapshot)
            .Select(static item => item.RecipeId!.Value)
            .Distinct()];

        IReadOnlyDictionary<RecipeId, MealRecipeSourceReadModel> legacyRecipesById = await sourceSnapshots.GetLegacyRecipesAsync(
            userId, legacyRecipeIds, forDiary, cancellationToken);

        // Product type is not snapshotted, so even complete snapshots need current metadata.
        // One bounded lookup also supplies fallback fields for legacy rows.
        ProductId[] legacyProductIds = [.. meals
            .SelectMany(static meal => meal.Items)
            .Where(static item => item.ProductId.HasValue)
            .Select(static item => item.ProductId!.Value)
            .Distinct()];

        IReadOnlyDictionary<ProductId, Product> legacyProductsById = await products.GetByIdsAsync(
            legacyProductIds, cancellationToken);

        return [.. meals.Select(meal => ToMealProjectionReadModel(meal, imageUrlsById, legacyRecipesById, legacyProductsById))];
    }

    private static MealProjectionReadModel ToMealProjectionReadModel(
        Meal meal,
        IReadOnlyDictionary<ImageAssetId, string> imageUrlsById,
        IReadOnlyDictionary<RecipeId, MealRecipeSourceReadModel> legacyRecipesById,
        IReadOnlyDictionary<ProductId, Product> legacyProductsById) {
        return new MealProjectionReadModel(
            meal.Id.Value,
            meal.Date,
            meal.MealType,
            meal.Comment,
            meal.ImageUrl,
            meal.ImageAssetId?.Value,
            meal.TotalCalories,
            meal.TotalProteins,
            meal.TotalFats,
            meal.TotalCarbs,
            meal.TotalFiber,
            meal.TotalAlcohol,
            meal.IsNutritionAutoCalculated,
            meal.ManualCalories,
            meal.ManualProteins,
            meal.ManualFats,
            meal.ManualCarbs,
            meal.ManualFiber,
            meal.ManualAlcohol,
            meal.PreMealSatietyLevel,
            meal.PostMealSatietyLevel,
            ToMealItemProjectionReadModels(meal, legacyRecipesById, legacyProductsById),
            ToMealAiSessionProjectionReadModels(meal, imageUrlsById)) { Revision = meal.GetEditRevision() };
    }

    private static List<MealItemProjectionReadModel> ToMealItemProjectionReadModels(
        Meal meal,
        IReadOnlyDictionary<RecipeId, MealRecipeSourceReadModel> legacyRecipesById,
        IReadOnlyDictionary<ProductId, Product> legacyProductsById) {
        return [.. meal.Items
            .OrderBy(static item => item.Id.Value)
            .Select(item => ToMealItemProjectionReadModel(item, meal.UserId, legacyRecipesById, legacyProductsById))];
    }

    private static MealItemProjectionReadModel ToMealItemProjectionReadModel(
        MealItem item,
        UserId userId,
        IReadOnlyDictionary<RecipeId, MealRecipeSourceReadModel> legacyRecipesById,
        IReadOnlyDictionary<ProductId, Product> legacyProductsById) {
        MealRecipeSourceReadModel? legacyRecipe = !item.HasNutritionSnapshot && item.RecipeId is { } recipeId
            && legacyRecipesById.TryGetValue(recipeId, out MealRecipeSourceReadModel? recipe)
                ? recipe
                : null;
        Product? legacyProduct = item.ProductId is { } productId
            && legacyProductsById.TryGetValue(productId, out Product? product) ? product : null;
        if (legacyProduct is not null && legacyProduct.Visibility != Visibility.Public && legacyProduct.OwnerUserId != userId.Value) {
            legacyProduct = null;
        }

        return new MealItemProjectionReadModel(
            item.Id.Value,
            item.MealId.Value,
            item.Amount,
            item.ProductId?.Value,
            item.SnapshotName ?? legacyProduct?.Name,
            item.SnapshotImageUrl ?? legacyProduct?.ImageUrl,
            item.SnapshotUnit ?? legacyProduct?.BaseUnit.ToString(),
            item.SnapshotBaseAmount ?? legacyProduct?.BaseAmount,
            item.SnapshotCaloriesPerBase ?? legacyProduct?.CaloriesPerBase,
            item.SnapshotProteinsPerBase ?? legacyProduct?.ProteinsPerBase,
            item.SnapshotFatsPerBase ?? legacyProduct?.FatsPerBase,
            item.SnapshotCarbsPerBase ?? legacyProduct?.CarbsPerBase,
            item.SnapshotFiberPerBase ?? legacyProduct?.FiberPerBase,
            item.SnapshotAlcoholPerBase ?? legacyProduct?.AlcoholPerBase,
            legacyProduct?.ProductType,
            item.RecipeId?.Value,
            item.SnapshotName ?? legacyRecipe?.Name,
            item.SnapshotImageUrl ?? legacyRecipe?.ImageUrl,
            GetRecipeServings(item, legacyRecipe),
            item.SnapshotCaloriesPerBase ?? legacyRecipe?.TotalCalories,
            item.SnapshotProteinsPerBase ?? legacyRecipe?.TotalProteins,
            item.SnapshotFatsPerBase ?? legacyRecipe?.TotalFats,
            item.SnapshotCarbsPerBase ?? legacyRecipe?.TotalCarbs,
            item.SnapshotFiberPerBase ?? legacyRecipe?.TotalFiber,
            item.SnapshotAlcoholPerBase ?? legacyRecipe?.TotalAlcohol,
            item.SourceAiItemId?.Value,
            item.Origin) {
            RecipeTotalGrams = item.SnapshotRecipeGramsPerServing ?? legacyRecipe?.TotalGrams,
            ProductMeasurementRevision = item.ProductId.HasValue ? item.SnapshotProductRevision : null,
            UnknownNutrients = item.HasNutritionSnapshot ? item.SnapshotUnknownNutrients
                : legacyRecipe?.UnknownNutrients ?? legacyProduct?.UnknownNutrients ?? item.SnapshotUnknownNutrients,
        };
    }

    private static int? GetRecipeServings(MealItem item, MealRecipeSourceReadModel? legacyRecipe) {
        if (item.HasNutritionSnapshot) {
            return 1;
        }

        return legacyRecipe?.Servings;
    }

    private static List<MealAiSessionProjectionReadModel> ToMealAiSessionProjectionReadModels(
        Meal meal,
        IReadOnlyDictionary<ImageAssetId, string> imageUrlsById) {
        return [.. meal.AiSessions
            .OrderBy(static session => session.RecognizedAtUtc)
            .Select(session => ToMealAiSessionProjectionReadModel(session, imageUrlsById))];
    }

    private static MealAiSessionProjectionReadModel ToMealAiSessionProjectionReadModel(
        MealAiSession session,
        IReadOnlyDictionary<ImageAssetId, string> imageUrlsById) {
        string? imageUrl = session.ImageAssetId.HasValue && imageUrlsById.TryGetValue(session.ImageAssetId.Value, out string? url)
            ? url
            : null;
        return new MealAiSessionProjectionReadModel(
            session.Id.Value,
            session.MealId.Value,
            session.ImageAssetId?.Value,
            imageUrl,
            session.Source,
            session.Status,
            session.RecognizedAtUtc,
            session.Notes,
            [.. session.Items
                .OrderBy(static item => item.Id.Value)
                .Select(ToMealAiItemProjectionReadModel)]);
    }

    private static MealAiItemProjectionReadModel ToMealAiItemProjectionReadModel(MealAiItem item) {
        return new MealAiItemProjectionReadModel(
            item.Id.Value,
            item.MealAiSessionId.Value,
            item.NameEn,
            item.NameLocal,
            item.Amount,
            item.Unit,
            item.Calories,
            item.Proteins,
            item.Fats,
            item.Carbs,
            item.Fiber,
            item.Alcohol,
            item.Confidence,
            item.Resolution);
    }
}
