using System.Globalization;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;
using FoodDiary.Modules.Dietologist.Application.Models;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals.Policies;

internal static class AttentionSignalPolicy {
    public static void AddClientSignals(
        ICollection<AttentionSignalModel> signals,
        ClientSummaryModel client,
        AttentionSignalMetricsReadModel metrics,
        GetAttentionSignalsQuery query,
        DateTime nowUtc) {
        if (client.Permissions.ShareMeals) {
            AddInactivitySignal(signals, client, metrics, Math.Clamp(query.InactivityDays, 1, 30), nowUtc);
        }

        if (client.Permissions.ShareStatistics && client.Permissions.ShareGoals) {
            AddCalorieSignal(
                signals,
                client,
                metrics,
                Math.Clamp(query.CalorieDeviationPercent, 5, 100),
                Math.Clamp(query.SustainedDays, 2, 14));
        }

        if (client.Permissions.ShareWeight) {
            AddWeightSignal(signals, client, metrics, Math.Clamp(query.WeightChangePercent, 0.5, 20));
        }
    }

    private static void AddInactivitySignal(
        ICollection<AttentionSignalModel> signals,
        ClientSummaryModel client,
        AttentionSignalMetricsReadModel metrics,
        int inactivityDays,
        DateTime nowUtc) {
        DateTime? lastMealUtc = metrics.LastMealAtUtc;
        double inactiveDays = lastMealUtc.HasValue
            ? (nowUtc - lastMealUtc.Value).TotalDays
            : (nowUtc - client.AcceptedAtUtc).TotalDays;
        if (inactiveDays < inactivityDays) {
            return;
        }

        DateTime detectedAt = lastMealUtc ?? client.AcceptedAtUtc;
        signals.Add(CreateSignal(
            client,
            "DiaryInactivity",
            inactiveDays >= inactivityDays * 2 ? "High" : "Medium",
            lastMealUtc.HasValue ? "NoRecentDiaryEntries" : "InsufficientDiaryData",
            detectedAt));
    }

    private static void AddCalorieSignal(
        ICollection<AttentionSignalModel> signals,
        ClientSummaryModel client,
        AttentionSignalMetricsReadModel metrics,
        double deviationPercent,
        int sustainedDays) {
        if (metrics.DailyCalorieTarget <= 0) {
            return;
        }

        AttentionSignalDailyCaloriesReadModel[] loggedDays = [
            .. metrics.DailyCalories
                .Where(day => day.Calories > 0)
                .OrderByDescending(day => day.Date)
                .Take(sustainedDays),
        ];
        if (loggedDays.Length < sustainedDays) {
            return;
        }

        bool sustained = loggedDays.All(day =>
            Math.Abs(day.Calories - metrics.DailyCalorieTarget) / metrics.DailyCalorieTarget * 100 >= deviationPercent);
        if (!sustained) {
            return;
        }

        double averageDeviation = loggedDays.Average(day =>
            Math.Abs(day.Calories - metrics.DailyCalorieTarget) / metrics.DailyCalorieTarget * 100);
        signals.Add(CreateSignal(
            client,
            "CalorieTargetDeviation",
            averageDeviation >= deviationPercent * 1.5 ? "High" : "Medium",
            "SustainedCalorieTargetDeviation",
            loggedDays.Max(day => day.Date)));
    }

    private static void AddWeightSignal(
        ICollection<AttentionSignalModel> signals,
        ClientSummaryModel client,
        AttentionSignalMetricsReadModel metrics,
        double changePercent) {
        AttentionSignalWeightPointReadModel[] points = [
            .. metrics.WeightPoints
                .Where(point => point.WeightKg > 0)
                .OrderBy(point => point.Date),
        ];
        if (points.Length < 2) {
            return;
        }

        double percent = Math.Abs(points[^1].WeightKg - points[0].WeightKg) /
                         points[0].WeightKg * 100;
        if (percent < changePercent) {
            return;
        }

        signals.Add(CreateSignal(
            client,
            "MaterialWeightChange",
            percent >= changePercent * 1.5 ? "High" : "Medium",
            "MaterialWeightChange",
            points[^1].Date));
    }

    private static AttentionSignalModel CreateSignal(
        ClientSummaryModel client,
        string type,
        string severity,
        string reason,
        DateTime detectedAtUtc) {
        string? displayName = string.Join(
            ' ',
            new[] { client.FirstName, client.LastName }.Where(value => !string.IsNullOrWhiteSpace(value)));
        if (string.IsNullOrWhiteSpace(displayName)) {
            displayName = client.Email;
        }

        string id = string.Create(
            CultureInfo.InvariantCulture,
            $"{type}:{client.UserId:N}:{detectedAtUtc:yyyyMMdd}");
        return new AttentionSignalModel(
            id,
            client.UserId,
            displayName,
            type,
            severity,
            reason,
            detectedAtUtc,
            SnoozedUntilUtc: null);
    }

    public static int SeverityOrder(string severity) => severity switch {
        "High" => 2,
        "Medium" => 1,
        _ => 0,
    };
}
