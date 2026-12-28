using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingEndPolicy {
    public static void End(FastingPlan plan, FastingOccurrence occurrence, DateTime endedAtUtc) {
        switch (plan.Type) {
            case FastingPlanType.Intermittent:
                occurrence.Complete(endedAtUtc);
                break;
            default:
                EndTimedOccurrence(occurrence, endedAtUtc);
                break;
        }

        plan.Stop(endedAtUtc);
    }

    private static void EndTimedOccurrence(FastingOccurrence occurrence, DateTime endedAtUtc) {
        DateTime targetReachedAtUtc = occurrence.StartedAtUtc.AddHours(occurrence.TargetHours ?? 0);
        if (endedAtUtc >= targetReachedAtUtc) {
            occurrence.Complete(endedAtUtc);
            return;
        }

        occurrence.Interrupt(endedAtUtc);
    }
}
