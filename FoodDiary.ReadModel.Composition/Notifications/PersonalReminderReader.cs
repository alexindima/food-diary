using System.Linq.Expressions;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Notifications;

internal sealed class PersonalReminderReader(ICompositionReadContext context) : IPersonalReminderReader {
    private static readonly Expression<Func<User, bool>> Eligible = user =>
        user.IsActive && user.DeletedAt == null && user.HealthConsentAcceptedAtUtc != null &&
        user.HealthConsentNoticeVersion == PrivacyNoticeVersions.Current &&
        (user.Preferences.MealReminderEnabled || user.Preferences.WeightReminderEnabled);

    public async Task<IReadOnlyList<PersonalReminderSchedule>> GetSchedulesAsync(
        PersonalReminderSchedule? after, int limit, CancellationToken cancellationToken) {
        IQueryable<User> users = context.Users.AsNoTracking().Where(Eligible);
        if (after is not null) {
            users = users.Where(user => EF.Functions.GreaterThan(
                ValueTuple.Create(user.Id, user.CreatedOnUtc), ValueTuple.Create(after.UserId, after.CreatedOnUtc)));
        }

        return await users.OrderBy(user => user.Id).ThenBy(user => user.CreatedOnUtc).Take(limit).Select(Project)
            .ToListAsync(cancellationToken);
    }

    public Task<PersonalReminderSchedule?> GetScheduleAsync(UserId userId, CancellationToken cancellationToken) =>
        context.Users.AsNoTracking().Where(Eligible).Where(user => user.Id == userId)
            .Select(Project).SingleOrDefaultAsync(cancellationToken);

    private static readonly Expression<Func<User, PersonalReminderSchedule>> Project = user =>
        new PersonalReminderSchedule(
            user.Id, user.CreatedOnUtc, user.Preferences.TimeZoneId,
            user.Preferences.MealReminderEnabled, user.Preferences.MealReminderMinuteOfDay, user.Preferences.MealReminderChangedOnUtc,
            user.Preferences.WeightReminderEnabled, user.Preferences.WeightReminderMinuteOfDay,
            user.Preferences.WeightReminderIsoDayOfWeek, user.Preferences.WeightReminderChangedOnUtc);

    public Task<bool> IsWeightPendingAsync(
        PersonalReminderSchedule schedule, DateTime firstDay, DateTime endExclusive, CancellationToken cancellationToken) =>
        context.Users.AsNoTracking().Where(Eligible).AnyAsync(user => user.Id == schedule.UserId &&
            user.Preferences.WeightReminderEnabled && user.Preferences.TimeZoneId == schedule.TimeZoneId &&
            user.Preferences.WeightReminderChangedOnUtc == schedule.WeightChangedOnUtc &&
            user.Preferences.WeightReminderMinuteOfDay == schedule.WeightMinuteOfDay &&
            user.Preferences.WeightReminderIsoDayOfWeek == schedule.WeightIsoDayOfWeek &&
            !context.WeightEntries.AsNoTracking().Any(entry => entry.UserId == user.Id && entry.Date >= firstDay && entry.Date < endExclusive),
            cancellationToken);

    public async Task<bool> IsMealPendingAsync(
        PersonalReminderSchedule schedule, DateTime fromUtc, DateTime untilUtc, DateTime dueUtc,
        DateTime nowUtc, CancellationToken cancellationToken) {
        // Check profile, actual meals (including recognition) and active occurrence in one statement.
        var pending = await context.Users.AsNoTracking().Where(Eligible)
            .Where(user => user.Id == schedule.UserId &&
                user.Preferences.MealReminderEnabled && user.Preferences.TimeZoneId == schedule.TimeZoneId &&
                user.Preferences.MealReminderChangedOnUtc == schedule.MealChangedOnUtc &&
                user.Preferences.MealReminderMinuteOfDay == schedule.MealMinuteOfDay &&
                !context.Meals.AsNoTracking().Any(meal => meal.UserId == user.Id && meal.Date >= fromUtc && meal.Date < untilUtc))
            .Select(user => new {
                Fast = context.FastingOccurrences.AsNoTracking()
                    .Where(item => item.UserId == user.Id && item.Plan.UserId == user.Id &&
                        item.Status == FastingOccurrenceStatus.Active && item.Plan.Status == FastingPlanStatus.Active &&
                        item.StartedAtUtc <= nowUtc)
                    .OrderByDescending(item => item.StartedAtUtc).ThenByDescending(item => item.Id)
                    .Select(item => new {
                        item.StartedAtUtc,
                        Intermittent = item.Plan.Type == FastingPlanType.Intermittent,
                        Hours = item.Plan.IntermittentFastHours ?? item.InitialTargetHours + item.AddedTargetHours,
                    }).FirstOrDefault(),
            }).SingleOrDefaultAsync(cancellationToken);
        if (pending is null) {
            return false;
        }
        if (pending.Fast is not { } fast) {
            return true;
        }

        // An active intermittent plan has a daily eating window. Also skip a missed
        // slot during the fast if a retry happens just after that window opens.
        return fast.Intermittent && fast.Hours is > 0 and < 24 &&
            (nowUtc - fast.StartedAtUtc).Hours >= fast.Hours &&
            (dueUtc < fast.StartedAtUtc || (dueUtc - fast.StartedAtUtc).Hours >= fast.Hours);
    }
}
