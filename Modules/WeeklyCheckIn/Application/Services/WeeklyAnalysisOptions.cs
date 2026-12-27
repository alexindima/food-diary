namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class WeeklyAnalysisOptions {
    // Set once for rollout. Null disables generation and historical periods before rollout remain ineligible.
    public DateTimeOffset? EnabledFromUtc { get; init; }

    // An empty pilot admits nobody. Expanding beyond the pilot is an explicit operation.
    public bool AllEligibleUsers { get; init; }
    public Guid[] PilotUserIds { get; init; } = [];

    public bool Includes(Guid owner) => AllEligibleUsers || PilotUserIds.Contains(owner);

    public bool SchedulerEnabled { get; init; }
    public bool ProcessingEnabled { get; init; }
    public bool NotificationEnabled { get; init; }

    public bool IsEnabled(DateTimeOffset now) => EnabledFromUtc <= now;
}
