using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Application.Commands.SendPersonalReminders;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Notifications.Contracts.Commands.SendPersonalReminders;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class PersonalReminderTests {
    private static readonly DateTime Sunday = new(2026, 1, 4, 9, 0, 0, DateTimeKind.Utc);

    private static PersonalReminderSchedule Schedule(string? zone = "UTC") =>
        new(UserId.New(), Sunday.AddDays(-10), zone, MealEnabled: true, 540, MealChangedOnUtc: null,
            WeightEnabled: true, 540, 7, WeightChangedOnUtc: null);

    [Theory]
    [InlineData("Europe/Berlin", 3, 29, 1, 0, 23)]
    [InlineData("Europe/Berlin", 10, 25, 0, 30, 25)]
    public void Due_HandlesSkippedAndRepeatedLocalTimeOnce(string zone, int month, int day, int hour, int minute, int hours) {
        PersonalReminderSchedule schedule = Schedule(zone) with { MealMinuteOfDay = 150 };
        var due = new DateTime(2026, month, day, hour, minute, 0, DateTimeKind.Utc);
        var result = PersonalReminderWindow.Due(schedule, NotificationTypes.MealReminder, due);

        Assert.NotNull(result);
        Assert.Equal(due, result.DueUtc);
        Assert.Equal(TimeSpan.FromHours(hours), result.EndExclusiveUtc - result.FromUtc);
        Assert.Null(PersonalReminderWindow.Due(schedule, NotificationTypes.MealReminder, due.AddHours(1)));
    }

    [Fact]
    public void Due_UsesLocalDayForMealsAndIsoWeekCalendarLabelsForWeight() {
        PersonalReminderSchedule schedule = Schedule("Asia/Kathmandu") with {
            MealMinuteOfDay = 0, WeightMinuteOfDay = 0, WeightIsoDayOfWeek = 1,
        };
        var now = new DateTime(2025, 12, 28, 18, 15, 0, DateTimeKind.Utc);
        var meal = PersonalReminderWindow.Due(schedule, NotificationTypes.MealReminder, now);
        var weight = PersonalReminderWindow.Due(schedule, NotificationTypes.WeightReminder, now);

        Assert.NotNull(meal);
        Assert.NotNull(weight);
        Assert.Equal(now, meal.FromUtc);
        Assert.Equal(now.AddDays(1), meal.EndExclusiveUtc);
        Assert.Equal("2025-12-29", meal.Intent.ReferenceId);
        Assert.Equal(now.Date.AddDays(1), weight.FromUtc);
        Assert.Equal(now.Date.AddDays(2), weight.EndExclusiveUtc);
        Assert.Equal("2025-12-29", weight.Intent.ReferenceId);
        Assert.Null(PersonalReminderWindow.Due(schedule, NotificationTypes.WeightReminder, now.AddDays(1)));
    }

    [Fact]
    public void Due_DoesNotBackfillLateOptInsOrStaleReminders() {
        PersonalReminderSchedule schedule = Schedule(zone: null);
        Assert.Null(PersonalReminderWindow.Due(schedule, NotificationTypes.MealReminder, Sunday.AddSeconds(-1)));
        Assert.Null(PersonalReminderWindow.Due(schedule, NotificationTypes.WeightReminder, Sunday.AddMinutes(15)));
        Assert.Null(PersonalReminderWindow.Due(schedule with { MealEnabled = false }, NotificationTypes.MealReminder, Sunday));
        Assert.Null(PersonalReminderWindow.Due(schedule with { WeightChangedOnUtc = Sunday.AddSeconds(1) },
            NotificationTypes.WeightReminder, Sunday.AddMinutes(2)));
        var weight = PersonalReminderWindow.Due(schedule, NotificationTypes.WeightReminder, Sunday.AddMinutes(14));
        Assert.NotNull(weight);
        Assert.Equal("2025-12-29", weight.Intent.ReferenceId);
        Assert.Equal(Sunday.Date.AddDays(1), weight.EndExclusiveUtc);
    }

    [Theory]
    [InlineData(NotificationTypes.MealReminder)]
    [InlineData(NotificationTypes.WeightReminder)]
    public void PushCategory_RequiresIndependentOptIn(string type) {
        var profile = new UserNotificationProfileModel(UserId.New(), HasPassword: true, Language: null,
            PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true, SocialPushNotificationsEnabled: true, 8, 12);
        Assert.False(WebPushDeliveryAudienceService.IsCategoryEnabled(profile, type));
        Assert.True(WebPushDeliveryAudienceService.IsCategoryEnabled(profile with {
            MealReminderEnabled = type is NotificationTypes.MealReminder,
            WeightReminderEnabled = type is NotificationTypes.WeightReminder,
        }, type));
    }

    [Fact]
    public async Task Handle_CreatesOnlyPendingEntriesAndSkipsPriorDeliveriesAsync() {
        PersonalReminderSchedule schedule = Schedule();
        IPersonalReminderReader reader = Substitute.For<IPersonalReminderReader>();
        reader.GetSchedulesAsync(after: null, Arg.Any<int>(), Arg.Any<CancellationToken>()).Returns([schedule]);
        reader.IsMealPendingAsync(schedule, Sunday.Date, Sunday.Date.AddDays(1), Sunday, Sunday, Arg.Any<CancellationToken>()).Returns(_ => true);
        INotificationDeduplicationService deduplication = Substitute.For<INotificationDeduplicationService>();
        INotificationWriter writer = Substitute.For<INotificationWriter>();
        IUnitOfWork unit = Substitute.For<IUnitOfWork>();
        var handler = new SendPersonalRemindersCommandHandler(reader, deduplication, writer, unit, new Clock(Sunday));
        var request = new SendPersonalRemindersCommand();

        Assert.Equal(1, await handler.Handle(request, CancellationToken.None));
        deduplication.ExistsAsync(schedule.UserId, NotificationTypes.MealReminder, "2026-01-04", Arg.Any<CancellationToken>()).Returns(_ => true);
        Assert.Equal(0, await handler.Handle(request, CancellationToken.None));
        await writer.Received(1).AddAsync(Arg.Is<NotificationRequest>(n =>
            n.UserId == schedule.UserId && n.Type == NotificationTypes.MealReminder && n.ReferenceId == "2026-01-04"),
            sendWebPush: true, Arg.Any<CancellationToken>());
        await unit.Received(1).SaveChangesAsync(Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Delivery_RechecksPendingEntryAndRejectsDisabledOrRescheduledWorkAsync() {
        PersonalReminderSchedule schedule = Schedule();
        IPersonalReminderReader reader = Substitute.For<IPersonalReminderReader>();
        reader.GetScheduleAsync(schedule.UserId, Arg.Any<CancellationToken>()).Returns(schedule);
        reader.IsWeightPendingAsync(schedule, Sunday.Date.AddDays(-6), Sunday.Date.AddDays(1), Arg.Any<CancellationToken>())
            .Returns(_ => true, _ => false);
        var eligibility = new PersonalReminderPushEligibility(reader);
        Task<bool> TryDeliveryAsync(string reference) => eligibility.CanDeliverAsync(
            schedule.UserId, NotificationTypes.WeightReminder, reference, Sunday, Sunday.AddMinutes(2), CancellationToken.None);

        Assert.False(await TryDeliveryAsync("2025-12-22"));
        Assert.True(await TryDeliveryAsync("2025-12-29"));
        Assert.False(await TryDeliveryAsync("2025-12-29"));
        reader.GetScheduleAsync(schedule.UserId, Arg.Any<CancellationToken>()).Returns(schedule with { WeightEnabled = false });
        Assert.False(await TryDeliveryAsync("2025-12-29"));
        reader.GetScheduleAsync(schedule.UserId, Arg.Any<CancellationToken>()).Returns(schedule with { WeightMinuteOfDay = 541 });
        Assert.False(await TryDeliveryAsync("2025-12-29"));
        await reader.Received(2).IsWeightPendingAsync(schedule, Sunday.Date.AddDays(-6), Sunday.Date.AddDays(1), Arg.Any<CancellationToken>());
    }

    private sealed class Clock(DateTime now) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(now);
    }
}
