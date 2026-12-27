namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

public sealed class WeeklyAnalysisOptions {
    // Set once for rollout. Null disables generation and historical periods before rollout remain ineligible.
    public DateTimeOffset? EnabledFromUtc { get; init; }

    public bool SchedulerEnabled { get; init; }
    public bool ProcessingEnabled { get; init; }
    public bool NotificationEnabled { get; init; }

    public bool IsEnabled(DateTimeOffset now) => EnabledFromUtc <= now;
}
