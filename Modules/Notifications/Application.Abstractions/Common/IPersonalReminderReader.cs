using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public interface IPersonalReminderReader {
    Task<IReadOnlyList<PersonalReminderSchedule>> GetSchedulesAsync(
        PersonalReminderSchedule? after, int limit, CancellationToken cancellationToken);

    Task<PersonalReminderSchedule?> GetScheduleAsync(UserId userId, CancellationToken cancellationToken);

    Task<bool> IsMealPendingAsync(
        PersonalReminderSchedule schedule, DateTime fromUtc, DateTime untilUtc, DateTime dueUtc,
        DateTime nowUtc, CancellationToken cancellationToken);

    Task<bool> IsWeightPendingAsync(
        PersonalReminderSchedule schedule, DateTime firstDay, DateTime endExclusive, CancellationToken cancellationToken);
}
