using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal sealed class FastingPushEligibility(
    IFastingOccurrenceReadModelRepository occurrences,
    IUserFastingReminderReadService reminders) : IFastingPushEligibility {
    public async Task<bool> IsCurrentAsync(
        UserId userId, string type, string? referenceId, DateTime nowUtc, CancellationToken cancellationToken) {
        if (string.IsNullOrEmpty(referenceId)) {
            return false;
        }
        FastingNotificationState? state = await occurrences.GetActiveNotificationStateAsync(userId, cancellationToken);
        if (state is null || state.StartedAtUtc > nowUtc) {
            return false;
        }

        TimeSpan elapsed = nowUtc - state.StartedAtUtc;
        Guid id = state.Id.Value;
        if (type is NotificationTypes.FastingCheckInReminder) {
            if (state.HasCheckIn) {
                return false;
            }
            IReadOnlyDictionary<UserId, UserFastingReminderModel> settings =
                await reminders.GetReminderSettingsAsync([userId], cancellationToken);
            return settings.TryGetValue(userId, out UserFastingReminderModel? profile) &&
                profile.ReminderDelays.DueHours.Any(hour => FastingNotificationWindow.IsWithinWindow(elapsed, hour) &&
                    string.Equals(referenceId, FastingCheckInReminderPlanner.Reference(id, hour), StringComparison.Ordinal));
        }
        if (type is NotificationTypes.FastingCompleted) {
            return state.PlanType != FastingPlanType.Intermittent &&
                state.TargetHours is { } target && FastingNotificationWindow.IsWithinWindow(elapsed, target) &&
                string.Equals(referenceId, FastingNotificationCandidatePlanner.CompletionReference(id, state.DurationRevision),
                    StringComparison.Ordinal);
        }

        // Scheduling can catch up on a previous phase for the feed. A push must still describe this exact cycle.
        int? fastHours = state.IntermittentFastHours ?? state.TargetHours;
        if (state.PlanType != FastingPlanType.Intermittent || fastHours is not (> 0 and < 24) ||
            state.IntermittentEatingWindowHours != 24 - fastHours.Value) {
            return false;
        }
        int cycle = elapsed.Days + 1;
        bool eating = elapsed.Hours >= fastHours.Value;
        return type switch {
            NotificationTypes.EatingWindowStarted when eating =>
                string.Equals(referenceId, FastingIntermittentNotificationPlanner.EatingReference(id, cycle), StringComparison.Ordinal),
            NotificationTypes.FastingWindowStarted when !eating && cycle > 1 =>
                string.Equals(referenceId, FastingIntermittentNotificationPlanner.FastingReference(id, cycle), StringComparison.Ordinal),
            _ => false,
        };
    }
}
