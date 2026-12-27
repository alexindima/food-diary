namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class WeeklyAnalysisOptions {
    // Set once for rollout. Null disables generation and historical periods before rollout remain ineligible.
    public DateTimeOffset? EnabledFromUtc { get; init; }

    // An empty pilot admits nobody. Expanding beyond the pilot is an explicit operation.
    public bool AllEligibleUsers { get; init; }
    public DateTimeOffset? AllEligibleFromUtc { get; init; }
    public IDictionary<string, DateTimeOffset> PilotFromUtc { get; init; } = new Dictionary<string, DateTimeOffset>(StringComparer.OrdinalIgnoreCase);

    public bool PublicAt(DateTime now) => AllEligibleUsers && AllEligibleFromUtc?.UtcDateTime <= now;

    public Guid[] PilotAt(DateTime now) => [.. PilotFromUtc
        .Where(entry => entry.Value.UtcDateTime <= now && Guid.TryParseExact(entry.Key, "D", out _))
        .Select(entry => Guid.Parse(entry.Key))];

    public DateTime Admission(Guid owner) {
        DateTime first = AllEligibleUsers ? AllEligibleFromUtc?.UtcDateTime ?? DateTime.MaxValue : DateTime.MaxValue;
        if (PilotFromUtc.TryGetValue(owner.ToString("D"), out DateTimeOffset pilot) && pilot.UtcDateTime < first) {
            first = pilot.UtcDateTime;
        }
        DateTime start = EnabledFromUtc?.UtcDateTime ?? DateTime.MaxValue;
        return first < start ? start : first;
    }

    public bool Includes(Guid owner, DateTime now) => Admission(owner) <= now;

    public bool SchedulerEnabled { get; init; }
    public bool ProcessingEnabled { get; init; }
    public bool NotificationEnabled { get; init; }

    public bool IsEnabled(DateTimeOffset now) => EnabledFromUtc <= now;
}
