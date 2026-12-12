using FoodDiary.Modules.Dietologist.Application.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class ClientTaskDueReminderProcessorTests {
    [Fact]
    public async Task ProcessAsync_MarksTaskAndCreatesOneNotification() {
        DateTime utcNow = DateTime.UtcNow;
        var task = ClientTask.Create(
            UserId.New(),
            UserId.New(),
            "Due soon",
            details: null,
            dueAtUtc: utcNow.AddHours(12));
        IClientTaskReminderRepository repository = Substitute.For<IClientTaskReminderRepository>();
        repository.GetDueForReminderAsync(
                Arg.Any<DateTime>(),
                Arg.Any<DateTime>(),
                Arg.Any<int>(),
                Arg.Any<CancellationToken>())
            .Returns(
                new[] { task },
                Array.Empty<ClientTask>());
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        var processor = new SendClientTaskRemindersCommandHandler(
            repository,
            notifications,
            new FixedTimeProvider(utcNow));

        int firstCount = await processor.Handle(new SendClientTaskRemindersCommand(), CancellationToken.None);
        int secondCount = await processor.Handle(new SendClientTaskRemindersCommand(), CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(1, firstCount),
            () => Assert.Equal(0, secondCount),
            () => Assert.Equal(utcNow, task.DueReminderSentAtUtc));
        await notifications.Received(1).AddAsync(
            Arg.Is<NotificationRequest>(notification => notification != null && notification.UserId == task.ClientUserId),
            sendWebPush: false,
            Arg.Any<CancellationToken>());
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow, TimeSpan.Zero);
    }
}
