using System.Globalization;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Queries.GetAttentionSignals;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Contracts.Models;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals.Policies;

internal static class AttentionSignalPolicy {
    public static bool CanManage(string signalId, DietologistInvitationReadModel invitation, DateTime nowUtc) {
        string[] parts = signalId.Split(':');
        if (parts.Length != 3 || !string.Equals(parts[1], invitation.InvitationId.ToString("N"), StringComparison.Ordinal) ||
            !DateOnly.TryParseExact(parts[2], "yyyyMMdd", CultureInfo.InvariantCulture, DateTimeStyles.None, out DateOnly date) ||
            date > DateOnly.FromDateTime(nowUtc.AddDays(1))) {
            return false;
        }

        DietologistPermissionsReadModel permissions = invitation.Permissions;
        return parts[0] switch {
            "DiaryInactivity" => permissions.ShareMeals,
            "CalorieTargetDeviation" => permissions.ShareStatistics && permissions.ShareGoals,
            "MaterialWeightChange" => permissions.ShareWeight,
            _ => false,
        };
    }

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
        DateTime? lastMealUtc = metrics.LastMealAtUtc >= client.AcceptedAtUtc ? metrics.LastMealAtUtc : null;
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
        AttentionSignalDailyCaloriesReadModel[] loggedDays = [
            .. metrics.DailyCalories
                .OrderByDescending(day => day.Date)
                .Take(sustainedDays),
        ];
        if (loggedDays.Length < sustainedDays ||
            loggedDays.Any(day => !day.IsComplete || day.Calories <= 0 || day.Target is not > 0)) {
            return;
        }

        double[] deviations = [.. loggedDays.Select(day => ChangePercent(day.Target.GetValueOrDefault(), day.Calories))];
        if (!deviations.All(deviation => deviation >= deviationPercent)) {
            return;
        }

        double averageDeviation = deviations.Average();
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

        double percent = ChangePercent(points[0].WeightKg, points[^1].WeightKg);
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

    // Stored decimal measurements such as 70 to 72.1 kg should meet an exact 3% threshold.
    private static double ChangePercent(double baseline, double actual) =>
        Math.Round(Math.Abs(actual - baseline) / baseline * 100, 10, MidpointRounding.ToEven);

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
            $"{type}:{client.InvitationId:N}:{detectedAtUtc:yyyyMMdd}");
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
