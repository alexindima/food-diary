using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Services;

internal sealed class PersonalReminderPushEligibility(IPersonalReminderReader reader) : IPersonalReminderPushEligibility {
    public async Task<bool> CanDeliverAsync(
        UserId userId, string type, string? referenceId, DateTime createdOnUtc, DateTime nowUtc, CancellationToken cancellationToken) {
        PersonalReminderSchedule? current = await reader.GetScheduleAsync(userId, cancellationToken);
        return current is not null &&
            PersonalReminderWindow.Due(current, type, nowUtc) is { } window &&
            window.DueUtc <= createdOnUtc &&
            string.Equals(window.Intent.ReferenceId, referenceId, StringComparison.Ordinal) &&
            await window.IsPendingAsync(reader, current, nowUtc, cancellationToken);
    }
}
