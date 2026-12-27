using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Notifications.Contracts.Commands.SendPersonalReminders;
using FoodDiary.Modules.Notifications.Contracts.Common;

namespace FoodDiary.Modules.Notifications.Application.Commands.SendPersonalReminders;

public sealed class SendPersonalRemindersCommandHandler(
    IPersonalReminderReader reader,
    IPersonalReminderHistory history,
    INotificationWriter writer,
    IUnitOfWork unitOfWork,
    TimeProvider clock) : IRequestHandler<SendPersonalRemindersCommand, int> {
    private const int BatchSize = 256;

    public async Task<int> Handle(SendPersonalRemindersCommand request, CancellationToken cancellationToken) {
        PersonalReminderSchedule? after = null;
        int sent = 0;
        while (true) {
            IReadOnlyList<PersonalReminderSchedule> page = await reader.GetSchedulesAsync(after, BatchSize, cancellationToken);
            int staged = await StagePageAsync(page, cancellationToken);

            // Persist the feed and its optional outbox entries together. The partial unique index
            // also fences concurrent jobs for the same user, reminder type and local period.
            if (staged > 0) {
                await unitOfWork.SaveChangesAsync(cancellationToken);
                sent += staged;
            }
            if (page.Count < BatchSize) {
                return sent;
            }
            // Only detach a fully committed page in this independent job scope.
            if (staged > 0 && !unitOfWork.HasPendingChanges) {
                unitOfWork.DiscardChanges();
            }
            after = page[^1];
        }
    }

    private async Task<int> StagePageAsync(IReadOnlyList<PersonalReminderSchedule> page, CancellationToken cancellationToken) {
        DateTime now = clock.GetUtcNow().UtcDateTime;
        var due = new List<(PersonalReminderSchedule Schedule, PersonalReminderKey Key)>();
        foreach (PersonalReminderSchedule schedule in page) {
            cancellationToken.ThrowIfCancellationRequested();
            Collect(schedule, NotificationTypes.MealReminder);
            Collect(schedule, NotificationTypes.WeightReminder);
        }

        if (due.Count == 0) {
            return 0;
        }

        IReadOnlySet<PersonalReminderKey> existing = await history.GetExistingAsync(
            due.Select(item => item.Key).ToArray(), cancellationToken);
        int staged = 0;
        foreach ((PersonalReminderSchedule schedule, PersonalReminderKey key) in due) {
            cancellationToken.ThrowIfCancellationRequested();
            DateTime current = clock.GetUtcNow().UtcDateTime;
            // A page can straddle midnight or the end of the grace period. Recheck the current
            // schedule version and the user's actual entries as close as possible to staging.
            if (existing.Contains(key) ||
                PersonalReminderWindow.Due(schedule, key.Type, current) is not { } window ||
                !string.Equals(window.Intent.ReferenceId, key.ReferenceId, StringComparison.Ordinal) ||
                !await window.IsPendingAsync(reader, schedule, current, cancellationToken)) {
                continue;
            }

            await writer.AddAsync(new NotificationRequest(schedule.UserId, window.Intent), sendWebPush: true, cancellationToken);
            staged++;
        }

        return staged;

        void Collect(PersonalReminderSchedule schedule, string type) {
            if (PersonalReminderWindow.Due(schedule, type, now) is { } window) {
                due.Add((schedule, new PersonalReminderKey(schedule.UserId, type, window.Intent.ReferenceId!)));
            }
        }
    }
}
