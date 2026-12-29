using FoodDiary.Modules.Usda.Contracts.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

internal static class WeeklyNutrientEvidence {
    private const int MinimumDays = 4;
    private static readonly string[] Metrics = [
        "vitamin_c_mg", "calcium_mg", "iron_mg", "sodium_mg", "potassium_mg", "magnesium_mg", "vitamin_b12_ug",
    ];

    // Two distinct meal times provide a comparison sample, not proof of a complete diary.
    public static bool CanCompare(AnalysisDay day) =>
        !day.Partial && day.Meals.Count >= 2 && day.Meals.Any(meal => meal.Time != day.Meals[0].Time);

    public static void Append(AnalysisSnapshot snapshot, List<AnalysisFact> facts) {
        if (snapshot.Micronutrients is not { Count: > 0 } values) {
            return;
        }

        var eligible = snapshot.Days.Where(CanCompare).ToDictionary(day => day.Date, day => day.Number);
        foreach (string metric in Metrics) {
            WeeklyMicronutrientDay[] samples = [.. values
                .Where(sample => string.Equals(sample.Metric, metric, StringComparison.Ordinal) && eligible.ContainsKey(sample.Date))
                .OrderBy(sample => sample.Date)];
            if (samples.Length < MinimumDays || !Consistent(samples)) {
                continue;
            }

            double mean = Math.Round(samples.Average(day => day.Amount), 2, MidpointRounding.AwayFromZero);
            if (double.IsFinite(mean)) {
                facts.Add(new AnalysisFact(AnalysisFacts.NextId(facts), "micronutrient", "current",
                    [.. samples.Select(sample => eligible[sample.Date])], metric, mean, Reference: samples[0].Reference));
            }
        }
    }

    private static bool Consistent(WeeklyMicronutrientDay[] samples) {
        double reference = samples[0].Reference;
        return double.IsFinite(reference) && reference > 0 &&
            samples.All(v => v.Reference.Equals(reference) && double.IsFinite(v.Amount) && v.Amount >= 0) &&
            samples.DistinctBy(v => v.Date).Count() == samples.Length;
    }
}
