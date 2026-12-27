namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public interface IPersonalReminderHistory {
    Task<IReadOnlySet<PersonalReminderKey>> GetExistingAsync(
        IReadOnlyCollection<PersonalReminderKey> candidates, CancellationToken cancellationToken);
}
