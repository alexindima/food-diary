using FoodDiary.Modules.Fasting.Domain.Enums;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingOccurrenceKinds {
    public static bool IsFasting(FastingOccurrenceKind kind) =>
        kind is FastingOccurrenceKind.FastingWindow or FastingOccurrenceKind.FastDay;

    public static bool IsFastingSession(FastingOccurrenceKind kind, FastingOccurrenceStatus status) =>
        IsFasting(kind) && status is FastingOccurrenceStatus.Active or FastingOccurrenceStatus.Completed or FastingOccurrenceStatus.Interrupted;
}
