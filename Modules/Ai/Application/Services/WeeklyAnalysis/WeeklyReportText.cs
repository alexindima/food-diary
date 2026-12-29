using System.Globalization;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

// The provider selects evidence only. Neither its prose nor a free-form food or meal label
// may become instructions, headings or advice in a saved report.
internal sealed class WeeklyReportText(WeeklyDiary diary) {
    private readonly bool _ru = diary.Locale is "ru";
    private readonly CultureInfo _culture = CultureInfo.GetCultureInfo(diary.Locale);

    public string Heading(WeeklyFact fact) {
        (string title, string goal, _) = Metric(fact.Metric);
        return fact.Kind switch {
            "daily_goal" => _ru ? $"Цель по {goal}" : $"{title} and your goal",
            "previous_week" => _ru ? $"{title} по сравнению с прошлой неделей" : $"{title} compared with last week",
            "weekend_vs_weekday" => _ru ? $"{title} в будни и выходные" : $"{title} on weekdays and weekends",
            "repeated_food" => _ru ? "Привычные продукты" : "Foods you log often",
            "meal_count" => _ru ? $"Как часто вы отмечали {Meal(fact.Subject)}" : $"How often you logged {Meal(fact.Subject)}",
            "meal_mean" => _ru ? $"Сколько калорий приходится на {Meal(fact.Subject)}" : $"Average calories at {Meal(fact.Subject)}",
            _ => throw new InvalidOperationException("Unknown weekly fact kind."),
        };
    }

    public string DescribePattern(WeeklyMealPattern pattern) {
        string count = Number(pattern.BelowDays);
        string total = Number(pattern.Fact.Days.Length);
        string tolerance = Number(pattern.Tolerance);
        string low = Number(pattern.BelowAverage);
        string near = Number(pattern.NearAverage);
        string meal = !_ru && pattern.Meal is "Snack" ? "snack time" : Meal(pattern.Meal);
        bool protein = pattern.Fact.Metric is "protein_g";
        if (_ru) {
            string goal = protein ? "белку" : "клетчатке";
            string nutrient = protein ? "белка" : "клетчатки";
            return $"В {count} из {total} сопоставимых дней до цели по {goal} не хватало более {tolerance} %. " +
                $"В эти дни на {meal} приходилось в среднем {low} г {nutrient}, а в дни ближе к цели — {near} г.";
        }
        string name = protein ? "protein" : "fiber";
        return $"You logged over {tolerance}% less {name} than your goal on {count} of {total} comparable days. " +
            $"You logged an average of {low} g of {name} at {meal} on those days and {near} g on days near your goal.";
    }

    public object Suggestion(WeeklyMealPattern pattern, int? targetDays) {
        string meal = !_ru && pattern.Meal is "Snack" ? "snack" : Meal(pattern.Meal);
        string title = _ru
            ? $"Попробуйте повторить {meal}, который вы отметили {RussianWeekday(pattern.Weekday)}"
            : $"Try the {meal} you logged on {_culture.DateTimeFormat.GetDayName(pattern.Weekday)}";
        string amount = Number(pattern.ExampleGrams);
        string description = (pattern.Fact.Metric, _ru) switch {
            ("protein_g", true) => $"В этом приёме пищи было {amount} г белка. Понаблюдайте, как долго после еды сохраняется сытость.",
            ("protein_g", false) => $"This meal contained {amount} g of protein. Notice how long you feel full after eating.",
            (_, true) => $"В этом приёме пищи было {amount} г клетчатки. Посмотрите, какую часть дневной цели составит ваша порция.",
            _ => $"This meal contained {amount} g of fiber. Check how much of your daily goal your portion accounts for.",
        };
        return new { title, description, suggestedFoods = pattern.Foods, evidenceIds = new[] { pattern.Fact.Id }, targetDays };
    }

    private static string RussianWeekday(DayOfWeek weekday) => weekday switch {
        DayOfWeek.Monday => "в понедельник",
        DayOfWeek.Tuesday => "во вторник",
        DayOfWeek.Wednesday => "в среду",
        DayOfWeek.Thursday => "в четверг",
        DayOfWeek.Friday => "в пятницу",
        DayOfWeek.Saturday => "в субботу",
        DayOfWeek.Sunday => "в воскресенье",
        _ => throw new ArgumentOutOfRangeException(nameof(weekday)),
    };

    public (string Title, string Description) MealExperiment(WeeklyFact fact) => (fact.Metric, _ru) switch {
        ("protein_g", true) => ("Попробуйте добавить к привычному блюду источник белка",
            "Если вам подходят яйца или бобовые, выберите один из этих вариантов. Понаблюдайте, как долго после еды сохраняется сытость."),
        ("protein_g", false) => ("Try adding a source of protein to a familiar meal",
            "Consider eggs or beans if they suit you. Notice how long you feel full after eating."),
        (_, true) => ("Попробуйте добавить к привычному блюду источник клетчатки",
            "Если вам подходят овощи или цельнозерновые продукты, выберите один вариант. Отметьте порцию и посмотрите, как изменился итог за день."),
        _ => ("Try adding a source of fiber to a familiar meal",
            "Consider vegetables or whole grains if they suit you. Log your portion and check how your daily total changes."),
    };

    public string? ActionTitle(string action, WeeklyFact fact) {
        string goal = Metric(fact.Metric).Name;
        return action switch {
            "log" when fact.Kind is "meal_count" or "meal_mean" => _ru
                ? $"Записывайте {Meal(fact.Subject)} сразу после еды"
                : $"Log {Meal(fact.Subject)} right after eating",
            "log" => _ru ? "Отмечайте каждый приём пищи сразу после еды" : "Log each meal right after eating",
            "portions" when fact.Kind is "meal_mean" or "meal_count" => _ru
                ? $"Уточняйте размер порций, когда отмечаете {Meal(fact.Subject)}"
                : $"Check portion sizes when logging {Meal(fact.Subject)}",
            "portions" => _ru ? "Проверяйте размер порций перед сохранением записи" : "Check portion sizes before saving each entry",
            "compare" when !diary.Limited && fact.Kind is "daily_goal" => _ru
                ? $"Вечером сверяйте итог дня с целью по {goal}"
                : $"Compare your daily total with your {goal} goal each evening",
            "variety" when !diary.Limited && fact.Kind is "repeated_food" =>
                _ru ? "Попробуйте другой вариант привычного блюда" : "Try a variation of a familiar meal",
            "maintain" when !diary.Limited && WeeklyDiaryContent.IsStrength(diary, fact) => _ru
                ? $"Продолжайте сверять записи с дневной целью по {goal}"
                : $"Keep checking your daily {goal} goal",
            _ => null,
        };
    }

    public string Describe(WeeklyFact fact) {
        string count = Number(fact.Days.Length);
        string value = Number(fact.Value);
        string days = _ru ? RussianDays(fact.Days.Length) : $"{count} days";
        return fact.Kind switch {
            "daily_goal" => DailyGoal(fact),
            "previous_week" or "weekend_vs_weekday" => Compare(fact),
            "repeated_food" => Repeat(fact),
            "meal_count" => _ru
                ? $"Вы отметили {Meal(fact.Subject)} в {count} из {Number(diary.LoggedDays)} дней с записями."
                : $"You logged {Meal(fact.Subject)} on {count} of {Number(diary.LoggedDays)} days with entries.",
            "meal_mean" => _ru
                ? $"На {Meal(fact.Subject)} в среднем приходилось {value} ккал по записям за {days}."
                : $"You logged an average of {value} kcal at {Meal(fact.Subject)} across {days}.",
            _ => throw new InvalidOperationException("Unknown weekly fact kind."),
        };
    }

    private string DailyGoal(WeeklyFact fact) {
        (string title, _, string unit) = Metric(fact.Metric);
        string average = $"{Number(fact.Value)} {unit}";
        string goal = $"{Number(fact.Reference!.Value)} {unit}";
        string result = _ru
            ? $"{title} в среднем за день — {average} при средней цели {goal}."
            : $"{title} averaged {average} a day against an average goal of {goal}.";
        if (WeeklyDiaryContent.GoalCoverage(diary, fact) is not { } coverage) {
            return result;
        }
        string tolerance = Number(coverage.TolerancePercent);
        if (WeeklyMealPattern.ConsistentlyBelow(diary, fact)) {
            string metric = Metric(fact.Metric).Name;
            return _ru
                ? $"Во все {Number(coverage.ComparableDays)} сопоставимых дней до цели по {metric} не хватало более {tolerance} %. {result}"
                : $"You logged over {tolerance}% less {metric} than your goal on all {Number(coverage.ComparableDays)} comparable days. {result}";
        }
        return _ru
            ? $"{result} В пределах ±{tolerance} % от цели — {Number(coverage.WithinGoalDays)} из {Number(coverage.ComparableDays)} дней."
            : $"{result} You were within {tolerance}% of your daily goal on {Number(coverage.WithinGoalDays)} of {Number(coverage.ComparableDays)} days.";
    }

    private string Compare(WeeklyFact fact) {
        (string title, _, string unit) = Metric(fact.Metric);
        string now = Deviation(fact.Value, unit);
        string before = Deviation(fact.Reference!.Value, unit);
        string days = Number(fact.Days.Length);
        if (fact.Kind is "previous_week") {
            return _ru
                ? $"{title} в среднем за день — {now}, неделей ранее — {before}. Сравнили одни и те же дни недели ({days})."
                : $"{title} averaged {now}, compared with {before} last week across {days} matching days.";
        }
        return _ru
            ? $"{title} в выходные в среднем — {now}, в будни — {before}."
            : $"{title} averaged {now} on weekends and {before} on weekdays.";
    }

    private string Deviation(double amount, string unit) {
        if (amount == 0) {
            return _ru ? "точно по цели" : "on target";
        }
        string magnitude = $"{Number(Math.Abs(amount))} {unit}";
        return _ru
            ? $"на {magnitude} {(amount > 0 ? "выше" : "ниже")} цели"
            : $"{magnitude} {(amount > 0 ? "above" : "below")} target";
    }

    private string Repeat(WeeklyFact fact) {
        // Labels are matched in memory only. A repeated ingredient can be linked to a
        // meal when its presence in that meal was verified on every reported day.
        string? type = diary.Days.Where(d => fact.Days.Contains(d.Number))
            .SelectMany(day => day.Meals.Where(meal => meal.Type is not null &&
                meal.Foods.Any(food => string.Equals(food.Name.Trim(), fact.Subject, StringComparison.OrdinalIgnoreCase)))
                .Select(meal => (day.Number, meal.Type)))
            .Distinct().GroupBy(m => m.Type, StringComparer.Ordinal)
            .FirstOrDefault(group => group.Count() == fact.Days.Length)?.Key;
        string count = Number(fact.Days.Length);
        return _ru
            ? $"Один и тот же продукт вы отмечали{(type is null ? "" : $" на {Meal(type)}")} в {count} из {Number(diary.LoggedDays)} дней с записями."
            : $"You logged the same food{(type is null ? "" : $" at {Meal(type)}")} on {count} of {Number(diary.LoggedDays)} days with entries.";
    }

    private string Meal(string? type) => type switch {
        "Breakfast" => _ru ? "завтрак" : "breakfast",
        "Lunch" => _ru ? "обед" : "lunch",
        "Dinner" => _ru ? "ужин" : "dinner",
        "Snack" => _ru ? "перекус" : "a snack",
        _ => _ru ? "другой приём пищи" : "another meal",
    };

    private (string Title, string Name, string Unit) Metric(string metric) => metric switch {
        "kcal" => _ru ? ("Калорийность", "калориям", "ккал") : ("Calories", "calorie", "kcal"),
        "protein_g" => _ru ? ("Белки", "белку", "г") : ("Protein", "protein", "g"),
        "fat_g" => _ru ? ("Жиры", "жирам", "г") : ("Fat", "fat", "g"),
        "carbs_g" => _ru ? ("Углеводы", "углеводам", "г") : ("Carbohydrates", "carbohydrate", "g"),
        "fiber_g" => _ru ? ("Клетчатка", "клетчатке", "г") : ("Fiber", "fiber", "g"),
        _ => (string.Empty, string.Empty, string.Empty),
    };

    private string RussianDays(int count) => count switch {
        1 => "1 день",
        2 or 3 or 4 => $"{Number(count)} дня",
        _ => $"{Number(count)} дней",
    };

    private string Number(double value) => value.ToString("0.##", _culture);
}
