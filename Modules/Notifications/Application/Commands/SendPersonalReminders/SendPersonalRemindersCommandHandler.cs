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
    INotificationDeduplicationService deduplication,
    INotificationWriter writer,
    IUnitOfWork unitOfWork,
    TimeProvider clock) : IRequestHandler<SendPersonalRemindersCommand, int> {
    private const int BatchSize = 256;

    public async Task<int> Handle(SendPersonalRemindersCommand request, CancellationToken cancellationToken) {
        PersonalReminderSchedule? after = null;
        int sent = 0;
        while (true) {
            IReadOnlyList<PersonalReminderSchedule> page = await reader.GetSchedulesAsync(after, BatchSize, cancellationToken);
            int staged = 0;
            foreach (PersonalReminderSchedule schedule in page) {
                cancellationToken.ThrowIfCancellationRequested();
                if (await StageAsync(schedule, NotificationTypes.MealReminder, cancellationToken)) {
                    staged++;
                }
                if (await StageAsync(schedule, NotificationTypes.WeightReminder, cancellationToken)) {
                    staged++;
                }
            }

            // Persist the feed and its optional outbox entries together. The partial unique index
            // also fences concurrent jobs for the same user, reminder type and local period.
            if (staged > 0) {
                await unitOfWork.SaveChangesAsync(cancellationToken);
                sent += staged;
            }
            if (page.Count < BatchSize) {
                return sent;
            }
            after = page[^1];
        }
    }

    private async Task<bool> StageAsync(PersonalReminderSchedule schedule, string type, CancellationToken cancellationToken) {
        DateTime now = clock.GetUtcNow().UtcDateTime;
        if (PersonalReminderWindow.Due(schedule, type, now) is not { } window ||
            await deduplication.ExistsAsync(schedule.UserId, type, window.Intent.ReferenceId!, cancellationToken) ||
            !await window.IsPendingAsync(reader, schedule, now, cancellationToken)) {
            return false;
        }

        // The writer always creates a bell item. It enqueues push only for an eligible, subscribed audience.
        await writer.AddAsync(new NotificationRequest(schedule.UserId, window.Intent), sendWebPush: true, cancellationToken);
        return true;
    }
}
