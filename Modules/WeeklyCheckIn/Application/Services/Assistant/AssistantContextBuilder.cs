using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Unicode;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;

public sealed class AssistantContextBuilder(IAnalysisMealReader meals, IUserDailyGoalsReadService goals,
    IWeeklyAnalysisReader reports, IReadSnapshotExecutor snapshots, AnalysisSnapshotBuilder reportSnapshots) {
    private static readonly JsonSerializerOptions ContextJson = new(JsonSerializerDefaults.Web) {
        Encoder = JavaScriptEncoder.Create(UnicodeRanges.BasicLatin, UnicodeRanges.Cyrillic),
    };
    private static readonly ReadSnapshotBudget Budget = new(TimeSpan.FromSeconds(15), MaximumQueries: 34);

    internal Task<string?> BuildAsync(UserId owner, AssistantContent content, string message, int days, TimeZoneInfo zone,
        DateTime now, Guid? reportId, CancellationToken cancellationToken) =>
        snapshots.ExecuteAsync(Budget, token => ReadAsync(owner, content, message, days, zone, now, reportId, token), cancellationToken);

    private async Task<string?> ReadAsync(UserId owner, AssistantContent content, string message, int days, TimeZoneInfo zone,
        DateTime now, Guid? reportId, CancellationToken token) {
        DateOnly today = LocalCalendar.DateAt(now, zone);
        DateOnly start = today.AddDays(1 - Math.Max(1, days));
        object? diary = null;
        object? goal = null;
        object? report = null;
        if (reportId.HasValue) {
            AnalysisReadRow? row = days == 0 ? null : await reports.FindReportAsync(owner, reportId.Value, token);
            if (row is not { Status: AnalysisStatus.Completed, InputChanged: false, DataVersion: not null } ||
                WeeklyAnalysisPeriod.Restore(row.LocalStart, row.TimeZoneId, row.StartUtc, row.EndUtc) is not { } period) {
                return null;
            }
            // A completed report may have become stale since the user opened its page.
            // Rebuild locally using the original interval. Only the two coverage counts leave this snapshot.
            AnalysisSnapshot? current = await reportSnapshots.ReadAsync(owner, period, !row.Trial, token);
            PreparedAnalysis? prepared = current is null ? null : AnalysisPayload.Prepare(current, row.Language, row.Trial);
            if (prepared is null || !string.Equals(prepared.DataVersion, row.DataVersion, StringComparison.Ordinal)) {
                return null;
            }
            report = new { from = row.LocalStart, prepared.Evidence.LoggedDays, prepared.Evidence.ComparableDays };
        }
        if (days > 0) {
            var entries = new List<AnalysisMeal>();
            for (int offset = 0; offset < days; offset += 7) {
                DateTime lower = LocalCalendar.StartOfDayUtc(start.AddDays(offset), zone);
                DateTime upper = LocalCalendar.StartOfDayUtc(start.AddDays(Math.Min(days, offset + 7)), zone);
                IReadOnlyList<AnalysisMeal>? batch = await meals.ReadAsync(owner, lower, upper, token);
                if (batch is null || batch.Count > 100 || batch.Sum(meal => (long)meal.Foods.Count) > 400) {
                    return null;
                }
                entries.AddRange(batch.Where(meal => meal.AtUtc >= lower && meal.AtUtc < upper && meal.AtUtc <= now));
            }
            diary = BuildDiary(entries, zone, start, today);
        }
        if (content.Settings.IncludeGoals) {
            DateOnly[] dates = [.. Enumerable.Range(0, Math.Max(1, days)).Select(start.AddDays)];
            IReadOnlyDictionary<DateOnly, UserDailyGoals> targets = await goals.GetDailyGoalsAsync(owner, dates, token);
            goal = dates.Select(date => new {
                date,
                kcal = targets.GetValueOrDefault(date)?.CalorieSchedule.GetTargetForDate(date.ToDateTime(TimeOnly.MinValue)),
            }).ToArray();
        }
        bool remember = content.Settings.MemoryEnabled;
        // Keep the user's latest words next to the dialogue, after potentially long diary data.
        return JsonSerializer.Serialize(new {
            diary,
            goal,
            report,
            memory = remember ? content.Memories.Select(item => item.Text).ToArray() : [],
            experiment = remember ? content.Experiment : null,
            history = content.Messages.TakeLast(Math.Min(content.ContextCount, 6)).Select(item => new { item.Role, item.Text }),
            message,
        }, ContextJson);
    }

    private static object BuildDiary(List<AnalysisMeal> entries, TimeZoneInfo zone, DateOnly from, DateOnly through) {
        var rows = entries.OrderBy(meal => meal.AtUtc)
            .Select(meal => new { date = LocalCalendar.DateAt(meal.AtUtc, zone), meal.Type, meal.Foods, meal.Totals }).ToArray();
        static bool Weekday(DateOnly day) => day.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday);
        var totals = rows.GroupBy(row => new { row.Type }).ToDictionary(group => group.Key, group =>
            new { all = group.Count(), weekdays = group.Count(meal => Weekday(meal.date)) });
        var frequent = rows.SelectMany(meal => meal.Foods.Select(food => food.Name.Trim())
                .Where(name => name.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase)
                .Select(name => new { name, meal.Type, meal.date }))
            .GroupBy(food => new { key = food.name.ToUpperInvariant(), food.Type })
            .Select(group => new {
                group.First().name,
                mealType = group.Key.Type,
                count = group.Count(),
                days = group.Select(x => x.date).Distinct().Count(),
                mealTypeTotal = totals[new { group.Key.Type }].all,
                weekdayCount = group.Count(x => Weekday(x.date)),
                weekdayMealTypeTotal = totals[new { group.Key.Type }].weekdays,
            })
            .OrderByDescending(group => group.days).ThenByDescending(group => group.count).ThenBy(group => group.name, StringComparer.Ordinal)
            .Take(18).ToArray();
        // Codes are local to this request. Identical labels with different units are different foods.
        // Preserve repeated lines, fractional quantities and unknown nutrients without repeating names.
        var catalog = rows.SelectMany(row => row.Foods).Select(food => new { food.Name, food.Unit })
            .Distinct().Select((food, code) => new { code, food.Name, food.Unit }).ToArray();
        Dictionary<(string Name, string? Unit), int> codes = catalog.ToDictionary(food => (food.Name, food.Unit), food => food.code);
        var days = rows.GroupBy(row => row.date).Select(day => new {
            date = day.Key,
            weekday = Weekday(day.Key),
            meals = day.Select(row => new {
                row.Type,
                items = row.Foods.Select(food => new double[] { codes[(food.Name, food.Unit)], food.Amount }),
                totals = new[] { row.Totals.Calories, row.Totals.Protein, row.Totals.Fat, row.Totals.Carbs, row.Totals.Fiber },
            }),
        }).ToArray();
        var reviewContrast = AssistantMealContrast.Find(rows.Select(row => new AssistantMealContrast.Sample(
            row.date, row.Type, row.Totals, [.. row.Foods.Select(food => codes[(food.Name, food.Unit)])])),
            code => catalog[code].Name.Trim());
        return new { from, through, loggedDays = days.Length, mealCount = rows.Length, frequentFoods = frequent, catalog, days, reviewContrast };
    }
}
