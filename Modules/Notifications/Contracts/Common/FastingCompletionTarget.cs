using System.Globalization;

namespace FoodDiary.Modules.Notifications.Contracts.Common;

public sealed record FastingCompletionTarget(Guid OccurrenceId, int DurationRevision) {
    // Retain the original reminder key so existing deliveries are still deduplicated.
    public string ToReference() => DurationRevision == 0
        ? $"fasting-completed:{OccurrenceId:D}"
        : string.Create(CultureInfo.InvariantCulture, $"fasting-completed:{OccurrenceId:D}:{DurationRevision}");

    public static FastingCompletionTarget? Parse(string? reference) {
        if (reference?.Split(':') is not ["fasting-completed", var id, .. var suffix] ||
            !Guid.TryParseExact(id, "D", out Guid occurrenceId) || occurrenceId == Guid.Empty) {
            return null;
        }
        return suffix switch {
            [] => new FastingCompletionTarget(occurrenceId, 0),
            [var revision] when int.TryParse(revision, NumberStyles.None, CultureInfo.InvariantCulture, out int number) =>
                new FastingCompletionTarget(occurrenceId, number),
            _ => null,
        };
    }
}
