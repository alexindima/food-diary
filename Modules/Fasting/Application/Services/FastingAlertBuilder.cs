using FoodDiary.Modules.Fasting.Contracts.Read.Models;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingAlertBuilder {
    public static IReadOnlyList<FastingMessageModel> Build(
        FastingOccurrenceReadModel? current,
        FastingCheckInSnapshot? latestCheckIn,
        DateTime nowUtc) {
        if (current is not { EndedAtUtc: null } || !FastingOccurrenceKinds.IsFasting(current.Kind)) {
            return [];
        }

        if (latestCheckIn is not null) {
            if (!HasRiskyCurrentCheckIn(latestCheckIn)) {
                return [];
            }

            return [
                new FastingMessageModel(
                    "current-warning",
                    "FASTING.INSIGHTS.CURRENT_WARNING_TITLE",
                    "FASTING.INSIGHTS.CURRENT_WARNING_BODY",
                    "warning"),
                new FastingMessageModel(
                    "risky",
                    "FASTING.PROMPTS.RISKY_TITLE",
                    "FASTING.PROMPTS.RISKY_BODY",
                    "warning"),
            ];
        }

        var alerts = new List<FastingMessageModel>();
        switch ((nowUtc - current.StartedAtUtc).TotalHours) {
            case >= 20:
                alerts.Add(new FastingMessageModel(
                    "late",
                    "FASTING.PROMPTS.LATE_TITLE",
                    "FASTING.PROMPTS.LATE_BODY",
                    "warning"));
                break;
            case >= 12:
                alerts.Add(new FastingMessageModel(
                    "mid",
                    "FASTING.PROMPTS.MID_TITLE",
                    "FASTING.PROMPTS.MID_BODY",
                    "neutral"));
                break;
        }

        return alerts;
    }

    private static bool HasRiskyCurrentCheckIn(FastingCheckInSnapshot latestCheckIn) {
        bool lowEnergy = latestCheckIn.EnergyLevel <= 2;
        bool lowMood = latestCheckIn.MoodLevel <= 2;
        bool hasRiskySymptom = latestCheckIn.Symptoms.Any(FastingSymptomCatalog.RiskySymptoms.Contains);

        return hasRiskySymptom && (lowEnergy || lowMood);
    }
}
