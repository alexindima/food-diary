using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Contracts.Commands.SendPersonalReminders;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedDeliveryContextsIntegrationTests {
    [RequiresDockerFact]
    public async Task PersonalReminders_DiscoverOnlyOptInsAndRecheckProgressAndConsentAsync() {
        await using FoodDiaryDbContext owner = await databaseFixture.CreateDbContextAsync();
        DateTime day = DateTime.UtcNow.Date.AddDays(2);
        DateTime due = day.AddHours(9);
        int isoDay = day.DayOfWeek == DayOfWeek.Sunday ? 7 : (int)day.DayOfWeek;
        DateTime monday = day.AddDays(1 - isoDay);
        User pending = CreateUser("pending", weight: true);
        User completed = CreateUser("completed", weight: true);
        User fasting = CreateUser("fasting", weight: false);
        User eating = CreateUser("eating", weight: false);
        User revoked = CreateUser("revoked", weight: true);
        revoked.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: false, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        owner.AddRange(pending, completed, fasting, eating, revoked, User.Create("default@example.com", "hash"));
        owner.AddRange(
            Meal.Create(completed.Id, day), WeightEntry.Create(completed.Id, monday, 72),
            Meal.Create(pending.Id, day.AddSeconds(-1)), Meal.Create(pending.Id, day.AddDays(1)),
            WeightEntry.Create(pending.Id, monday.AddDays(-1), 72));
        AddFast(fasting, due.AddHours(-4));
        AddFast(eating, due.AddHours(-19));
        await owner.SaveChangesAsync();

        await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(owner.Database.GetConnectionString()!);
        await using ServiceProvider services = CreateWebPushServices(worker)
            .AddSingleton<TimeProvider>(new PersonalReminderClock(due)).BuildServiceProvider();
        IPersonalReminderReader reader = services.GetRequiredService<IPersonalReminderReader>();
        IReadOnlyList<PersonalReminderSchedule> first = await reader.GetSchedulesAsync(after: null, 2, CancellationToken.None);
        IReadOnlyList<PersonalReminderSchedule> last = await reader.GetSchedulesAsync(first[^1], 3, CancellationToken.None);
        Assert.Equal(4, first.Concat(last).Select(row => row.UserId).Distinct().Count());
        IRequestHandler<SendPersonalRemindersCommand, int> handler = services.GetRequiredService<IRequestHandler<SendPersonalRemindersCommand, int>>();
        var command = new SendPersonalRemindersCommand();
        Assert.Equal(3, await handler.Handle(command, CancellationToken.None));
        Assert.Equal(0, await handler.Handle(command, CancellationToken.None));
        List<Notification> sent = await owner.Notifications.AsNoTracking().ToListAsync();
        Assert.Equal(3, sent.Count);
        Assert.Empty(await owner.NotificationWebPushOutbox.AsNoTracking().ToListAsync());
        Assert.Contains(sent, item => item.UserId == eating.Id && item.Type is NotificationTypes.MealReminder);
        Notification meal = Assert.Single(sent, item => item.UserId == pending.Id && item.Type is NotificationTypes.MealReminder);
        Notification weight = Assert.Single(sent, item => item.UserId == pending.Id && item.Type is NotificationTypes.WeightReminder);

        IPersonalReminderPushEligibility guard = services.GetRequiredService<IPersonalReminderPushEligibility>();
        Assert.True(await guard.CanDeliverAsync(pending.Id, meal.Type, meal.ReferenceId, due, due, CancellationToken.None));
        Assert.True(await guard.CanDeliverAsync(pending.Id, weight.Type, weight.ReferenceId, due, due, CancellationToken.None));
        owner.AddRange(Meal.Create(pending.Id, due), WeightEntry.Create(pending.Id, day, 71));
        await owner.SaveChangesAsync();
        Assert.False(await guard.CanDeliverAsync(pending.Id, meal.Type, meal.ReferenceId, due, due, CancellationToken.None));
        Assert.False(await guard.CanDeliverAsync(pending.Id, weight.Type, weight.ReferenceId, due, due, CancellationToken.None));

        User CreateUser(string name, bool weight) {
            var user = User.Create($"{name}@example.com", "hash");
            user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
            user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default,
                PersonalReminders: new PersonalReminderUpdate(MealReminderEnabled: true, MealReminderMinuteOfDay: 540,
                    WeightReminderEnabled: weight, WeightReminderIsoDayOfWeek: isoDay)));
            return user;
        }

        void AddFast(User user, DateTime start) {
            var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, start);
            owner.AddRange(plan, FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, start, 1, 16));
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class PersonalReminderClock(DateTime due) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(due);
    }
}
