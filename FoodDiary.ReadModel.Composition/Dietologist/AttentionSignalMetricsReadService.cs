using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Dietologist;

internal sealed class AttentionSignalMetricsReadService(ICompositionReadContext context)
    : IAttentionSignalMetricsReadService {
    public async Task<IReadOnlyList<AttentionSignalMetricsReadModel>> GetAsync(
        IReadOnlyCollection<AttentionSignalScope> clients, DateTime nowUtc, int lookbackDays,
        CancellationToken cancellationToken = default) {
        if (clients.Count == 0) {
            return [];
        }

        UserId[] ids = [.. clients.Select(client => client.UserId).Distinct()];
        UserId[] diaryIds = [.. clients.Where(client => client.Diary).Select(client => client.UserId)];
        UserId[] calorieIds = [.. clients.Where(client => client.Calories).Select(client => client.UserId)];
        UserId[] weightIds = [.. clients.Where(client => client.Weight).Select(client => client.UserId)];
        var users = await context.Users.AsNoTracking().Where(user => Enumerable.Contains(ids, user.Id))
            .Select(user => new { user.Id, user.Preferences.TimeZoneId }).ToListAsync(cancellationToken);
        var calendars = users.ToDictionary(user => user.Id,
            user => new Calendar(UserCalendar.ResolveTimeZone(user.TimeZoneId), nowUtc, lookbackDays));

        Dictionary<UserId, DateTime> lastMeals = diaryIds.Length == 0 ? [] : await context.Meals.AsNoTracking()
            .Where(meal => Enumerable.Contains(diaryIds, meal.UserId) && meal.Date <= nowUtc)
            .GroupBy(meal => meal.UserId)
            .Select(group => new { Id = group.Key, Last = group.Max(meal => meal.Date) })
            .ToDictionaryAsync(row => row.Id, row => row.Last, cancellationToken);

        if (calorieIds.Length > 0 && calendars.Count > 0) {
            await ReadCaloriesAsync(calorieIds, calendars, cancellationToken);
        }

        if (weightIds.Length > 0 && calendars.Count > 0) {
            // Weight timestamps encode a calendar date, unlike meal instants.
            DateTime first = calendars.Values.Min(calendar => calendar.FirstWeightDate);
            DateTime last = calendars.Values.Max(calendar => calendar.Today);
            var weights = await context.WeightEntries.AsNoTracking()
                .Where(entry => Enumerable.Contains(weightIds, entry.UserId) && entry.Date >= first && entry.Date <= last)
                .OrderBy(entry => entry.Date).ThenBy(entry => entry.Id)
                .Select(entry => new { entry.UserId, entry.Date, entry.WeightKg })
                .ToListAsync(cancellationToken);
            foreach (var entry in weights) {
                if (calendars.TryGetValue(entry.UserId, out Calendar? calendar) &&
                    entry.Date >= calendar.FirstWeightDate && entry.Date <= calendar.Today) {
                    calendar.Weights.Add(new AttentionSignalWeightPointReadModel(entry.Date, entry.WeightKg));
                }
            }
        }

        return [.. calendars.Select(pair => new AttentionSignalMetricsReadModel(
            pair.Key.Value, lastMeals.TryGetValue(pair.Key, out DateTime lastMeal) ? lastMeal : null,
            pair.Value.DailyCalories(), pair.Value.Weights))];
    }

    private async Task ReadCaloriesAsync(
        UserId[] ids, Dictionary<UserId, Calendar> calendars, CancellationToken cancellationToken) {
        // One baseline and the final revision of each day, as in the diary goal timeline.
        DateOnly first = calendars.Values.Min(calendar => calendar.FirstMealDay);
        DateOnly last = calendars.Values.Max(calendar => calendar.TodayLocal);
        IQueryable<UserGoalRevision> revisions = context.Users.AsNoTracking().Where(user => Enumerable.Contains(ids, user.Id))
            .SelectMany(user => user.NutritionProfile.GoalHistory).AsNoTracking();
        var goals = await revisions.Where(revision =>
                (revision.EffectiveFrom <= first && revision.Revision == revisions
                    .Where(other => other.UserId == revision.UserId && other.EffectiveFrom <= first)
                    .Max(other => (long?)other.Revision)) ||
                (revision.EffectiveFrom > first && revision.EffectiveFrom < last && revision.Revision == revisions
                    .Where(other => other.UserId == revision.UserId && other.EffectiveFrom == revision.EffectiveFrom)
                    .Max(other => other.Revision)))
            .OrderByDescending(revision => revision.Revision)
            .Select(row => new {
                row.UserId,
                row.EffectiveFrom,
                Schedule = new UserCalorieSchedule(row.DailyCalorieTarget, row.CalorieCyclingEnabled,
                    row.MondayCalories, row.TuesdayCalories, row.WednesdayCalories, row.ThursdayCalories,
                    row.FridayCalories, row.SaturdayCalories, row.SundayCalories),
            }).ToListAsync(cancellationToken);
        foreach (var goal in goals) {
            if (calendars.TryGetValue(goal.UserId, out Calendar? calendar)) {
                calendar.Schedule.Add((goal.EffectiveFrom, goal.Schedule));
            }
        }

        DateTime start = calendars.Values.Min(calendar => calendar.StartUtc);
        DateTime end = calendars.Values.Max(calendar => calendar.EndUtc);
        // Stream scalar rows into bounded per-day totals. A partial meal cannot make
        // a low daily total appear reliable, but explicit manual values take precedence.
        var meals = context.Meals.AsNoTracking()
            .Where(meal => Enumerable.Contains(ids, meal.UserId) && meal.Date >= start && meal.Date < end)
            .Select(meal => new {
                meal.UserId,
                meal.Date,
                Calories = meal.ManualCalories ?? meal.TotalCalories,
                Incomplete = meal.IsNutritionAutoCalculated && meal.Items.Any(item =>
                    (item.SnapshotUnknownNutrients & ProductNutrient.Calories) != ProductNutrient.None ||
                    !item.SnapshotBaseAmount.HasValue || !item.SnapshotCaloriesPerBase.HasValue),
            });
        await foreach (var meal in meals.AsAsyncEnumerable().WithCancellation(cancellationToken)) {
            if (calendars.TryGetValue(meal.UserId, out Calendar? calendar) &&
                meal.Date >= calendar.StartUtc && meal.Date < calendar.EndUtc) {
                calendar.AddMeal(meal.Date, meal.Calories, meal.Incomplete);
            }
        }
    }

    private sealed class Calendar {
        private readonly TimeZoneInfo _zone;
        private readonly Dictionary<DateOnly, (double Calories, bool Incomplete)> _totals = [];

        public Calendar(TimeZoneInfo zone, DateTime nowUtc, int lookbackDays) {
            _zone = zone;
            TodayLocal = LocalCalendar.DateAt(nowUtc, zone);
            Today = TodayLocal.ToDateTime(TimeOnly.MinValue, DateTimeKind.Utc);
            FirstWeightDate = Today.AddDays(1 - lookbackDays);
            FirstMealDay = TodayLocal.AddDays(-lookbackDays);
            StartUtc = LocalCalendar.StartOfDayUtc(FirstMealDay, zone);
            EndUtc = LocalCalendar.StartOfDayUtc(TodayLocal, zone);
        }

        public DateTime FirstWeightDate { get; }
        public DateTime Today { get; }
        public DateOnly FirstMealDay { get; }
        public DateOnly TodayLocal { get; }
        public DateTime StartUtc { get; }
        public DateTime EndUtc { get; }
        public List<(DateOnly From, UserCalorieSchedule Goal)> Schedule { get; } = [];
        public List<AttentionSignalWeightPointReadModel> Weights { get; } = [];

        public void AddMeal(DateTime instant, double calories, bool incomplete) {
            DateOnly date = LocalCalendar.DateAt(instant, _zone);
            (double sum, bool partial) = _totals.GetValueOrDefault(date);
            _totals[date] = (sum + calories, partial || incomplete);
        }

        public IReadOnlyList<AttentionSignalDailyCaloriesReadModel> DailyCalories() =>
            [.. _totals.OrderBy(pair => pair.Key).Select(pair => new AttentionSignalDailyCaloriesReadModel(
                LocalCalendar.StartOfDayUtc(pair.Key, _zone), pair.Value.Calories,
                Schedule.FirstOrDefault(goal => goal.From <= pair.Key).Goal.GetReportTargetForDate(pair.Key),
                !pair.Value.Incomplete))];
    }
}
