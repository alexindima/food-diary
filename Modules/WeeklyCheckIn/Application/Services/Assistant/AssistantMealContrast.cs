using FoodDiary.Modules.Meals.Contracts.Models;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;

// A question candidate, never a verdict about a food. The codes reference the existing diary catalog.
internal sealed record AssistantMealContrast(string MealType, int[] UsualCodes, int[] OtherCodes) {
    internal sealed record Sample(DateOnly Date, string? Type, AnalysisNutrients Totals, int[] Codes);

    private sealed record Pattern(int[] Codes, HashSet<string> Names, int Days, int Span, double Protein, double Fiber);

    internal static AssistantMealContrast? Find(IEnumerable<Sample> samples, Func<int, string> name) {
        // Multiple entries for the same slot could be parts of one meal. Keep them all in the diary
        // but do not use that day to support either side of a comparison for this meal type.
        IEnumerable<IGrouping<string, Sample>> slots = samples.Where(row => !string.IsNullOrWhiteSpace(row.Type))
            .GroupBy(row => (row.Type, row.Date))
            .Where(group => group.Count() == 1)
            .Select(group => group.First())
            .Where(row => row.Codes.Length > 0 && row.Totals is { Protein: >= 0, Fiber: >= 0 })
            .GroupBy(row => row.Type!, StringComparer.Ordinal);

        // Both sides must recur. A meaningful relative gap in BOTH recorded medians is a
        // prioritisation heuristic for a broad review, not a dietary target or a causal claim.
        IEnumerable<AssistantMealContrast> candidates =
            from slot in slots
            let patterns = Patterns(slot, name)
            from usual in patterns
            where usual.Days >= 3 && (usual.Protein > 0 || usual.Fiber > 0)
            from other in patterns
            where other.Days >= 2 && usual.Days >= other.Days
            where other.Protein > 0 && other.Fiber > 0
            where !usual.Names.SetEquals(other.Names)
            let gap = Math.Min(1 - (usual.Protein / other.Protein), 1 - (usual.Fiber / other.Fiber))
            where gap >= 0.25
            orderby usual.Span >= 7 descending, usual.Days descending, gap descending, other.Days descending
            select new AssistantMealContrast(slot.Key, usual.Codes, other.Codes);
        return candidates.FirstOrDefault();
    }

    private static Pattern[] Patterns(IEnumerable<Sample> slot, Func<int, string> name) =>
        [.. slot.Select(row => new { row.Date, row.Totals, codes = row.Codes.Distinct().Order().ToArray() })
            .GroupBy(row => string.Join(',', row.codes), StringComparer.Ordinal)
            .Where(group => group.Count() >= 2)
            .Select(group => new Pattern(group.First().codes, group.First().codes.Select(name).ToHashSet(StringComparer.OrdinalIgnoreCase), group.Count(),
                group.Max(row => row.Date.DayNumber) - group.Min(row => row.Date.DayNumber),
                Median(group.Select(row => row.Totals.Protein!.Value)),
                Median(group.Select(row => row.Totals.Fiber!.Value))))];

    private static double Median(IEnumerable<double> values) {
        double[] ordered = [.. values.Order()];
        int middle = ordered.Length / 2;
        return ordered.Length % 2 == 0 ? (ordered[middle - 1] + ordered[middle]) / 2 : ordered[middle];
    }
}
