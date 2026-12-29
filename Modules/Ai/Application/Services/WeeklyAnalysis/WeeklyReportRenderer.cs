using System.Text.Json;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;

namespace FoodDiary.Modules.Ai.Application.Services.WeeklyAnalysis;

internal sealed class WeeklyReportRenderer(WeeklyDiary diary) {
    private readonly Dictionary<string, WeeklyFact> _facts = diary.Facts
        .Where(f => f.Kind is not "micronutrient").ToDictionary(f => f.Id, StringComparer.Ordinal);
    private readonly WeeklyReportText _text = new(diary);
    private readonly HashSet<string> _shown = [with(StringComparer.Ordinal)];

    public string? Render(JsonElement root, object[]? quality = null) {
        string id = root.GetProperty("summaryFactId").GetString()!;
        string[] strengths = Ids(root, "strengths");
        string[] observations = Ids(root, "observations");
        string[] selected = [.. strengths, .. observations];
        if (!_facts.TryGetValue(id, out WeeklyFact? main) ||
            selected.Distinct(StringComparer.Ordinal).Count() != selected.Length ||
            !selected.All(_facts.ContainsKey) || !strengths.All(item => WeeklyDiaryContent.IsStrength(diary, _facts[item]))) {
            return null;
        }

        JsonElement focus = root.GetProperty("weeklyFocus");
        JsonElement recommendations = root.GetProperty("recommendations");
        WeeklyMealPattern? pattern = SelectPattern(focus, recommendations, id);
        if (pattern is not null) {
            // Preserve a different selected insight when a pinned prompt led with a number.
            if (!selected.Contains(id, StringComparer.Ordinal) && !string.Equals(pattern.Fact.Id, id, StringComparison.Ordinal)) {
                observations = [id, .. observations.Take(2)];
            }
            main = pattern.Fact;
            _shown.Add(_text.Describe(main));
        }
        string summary = pattern is null ? _text.Describe(main) : _text.DescribePattern(pattern);
        _shown.Add(summary);
        List<object> positives = Observations(strengths);
        List<object> patterns = Observations(observations);
        if (Action(focus) is not { } weeklyFocus ||
            Recommendations(recommendations, focus, pattern) is not { } advice) {
            return null;
        }
        if (pattern is not null && Compares(focus, pattern)) {
            weeklyFocus = _text.Suggestion(pattern, TargetDays(focus));
        }
        return JsonSerializer.Serialize(new {
            status = root.GetProperty("status"),
            summary,
            evidenceIds = new[] { main.Id },
            strengths = positives,
            observations = patterns,
            recommendations = advice,
            weeklyFocus,
            quality,
        });
    }

    private WeeklyMealPattern? SelectPattern(JsonElement focus, JsonElement recommendations, string summary) {
        WeeklyMealPattern[] candidates = WeeklyMealPattern.Find(diary);
        return candidates.FirstOrDefault(p => Compares(focus, p))
            ?? candidates.FirstOrDefault(p => recommendations.EnumerateArray().Any(r => Compares(r, p)))
            ?? candidates.FirstOrDefault(p => string.Equals(p.Fact.Id, summary, StringComparison.Ordinal))
            ?? candidates.FirstOrDefault();
    }

    private static bool Compares(JsonElement item, WeeklyMealPattern pattern) =>
        item.GetProperty("action").ValueEquals("compare") && item.GetProperty("factId").ValueEquals(pattern.Fact.Id);

    private List<object>? Recommendations(JsonElement items, JsonElement focus, WeeklyMealPattern? pattern) {
        var recommendations = new List<object>();
        if (pattern is not null && !Compares(focus, pattern)) {
            recommendations.Add(_text.Suggestion(pattern, targetDays: null));
        }
        var actions = new HashSet<string>(StringComparer.Ordinal);
        foreach (JsonElement item in items.EnumerateArray()) {
            string action = item.GetProperty("action").GetString()!;
            bool show = recommendations.Count < 3 && !focus.GetProperty("action").ValueEquals(action) &&
                (pattern is null || !Compares(item, pattern));
            if (!actions.Add(action) || Action(item, showFact: show) is not { } advice) {
                return null;
            }
            if (show) {
                recommendations.Add(advice);
            }
        }
        return recommendations;
    }

    private static int? TargetDays(JsonElement item) =>
        item.TryGetProperty("targetDays", out JsonElement days) && days.ValueKind != JsonValueKind.Null ? days.GetInt32() : null;

    private static string[] Ids(JsonElement root, string key) =>
        [.. root.GetProperty(key).EnumerateArray().Select(element => element.GetString()!)];

    private List<object> Observations(string[] ids) {
        var result = new List<object>();
        foreach (string id in ids) {
            WeeklyFact fact = _facts[id];
            string description = _text.Describe(fact);
            if (_shown.Add(description)) {
                result.Add(new { title = _text.Heading(fact), description, evidenceIds = new[] { id } });
            }
        }
        return result;
    }

    private object? Action(JsonElement item, bool showFact = true) {
        string id = item.GetProperty("factId").GetString()!;
        if (!_facts.TryGetValue(id, out WeeklyFact? fact) ||
            _text.ActionTitle(item.GetProperty("action").GetString()!, fact) is not { } title) {
            return null;
        }
        string detail = _text.Describe(fact);
        string? description = showFact && _shown.Add(detail) ? detail : null;
        if (item.GetProperty("action").ValueEquals("compare") && WeeklyMealPattern.ConsistentlyBelow(diary, fact)) {
            (title, string experiment) = _text.MealExperiment(fact);
            description = description is null ? experiment : $"{description} {experiment}";
        }
        return new {
            title,
            description,
            evidenceIds = new[] { id },
            targetDays = TargetDays(item),
        };
    }
}
