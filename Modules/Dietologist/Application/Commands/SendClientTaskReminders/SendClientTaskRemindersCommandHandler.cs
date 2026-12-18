using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;

namespace FoodDiary.Modules.Dietologist.Application.Commands.SendClientTaskReminders;

public sealed class SendClientTaskRemindersCommandHandler(
    IClientTaskReminderRepository taskRepository,
    INotificationWriter notificationWriter,
    TimeProvider timeProvider) : ICommandHandler<SendClientTaskRemindersCommand, int> {
    private static readonly TimeSpan ReminderWindow = TimeSpan.FromHours(24);

    public async Task<int> Handle(SendClientTaskRemindersCommand command, CancellationToken cancellationToken) {
        DateTime utcNow = command.RunStartedAtUtc ?? timeProvider.GetUtcNow().UtcDateTime;
        IReadOnlyList<ClientTask> tasks = await taskRepository.GetDueForReminderAsync(
            utcNow,
            utcNow.Add(ReminderWindow),
            SendClientTaskRemindersCommand.BatchSize,
            cancellationToken);

        foreach (ClientTask task in tasks) {
            await notificationWriter.AddAsync(
                DietologistNotificationFactory.CreateClientTaskDueSoon(
                    task.ClientUserId, DietologistDeliveryEligibility.CreateReminderReference(task)),
                cancellationToken: cancellationToken);
            task.MarkDueReminderSent(utcNow);
        }

        return tasks.Count;
    }
}
