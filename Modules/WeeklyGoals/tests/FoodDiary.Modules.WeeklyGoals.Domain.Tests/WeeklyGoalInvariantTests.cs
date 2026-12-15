using FoodDiary.Modules.WeeklyGoals.Domain.Entities;
using FoodDiary.Modules.WeeklyGoals.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyGoals.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class WeeklyGoalInvariantTests {
    private static readonly DateTime WeekStart = new(2026, 8, 10, 0, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData(3)]
    [InlineData(5)]
    [InlineData(7)]
    public void Create_AcceptsSupportedTargets(int targetDays) {
        var goal = WeeklyGoal.Create(
            UserId.New(),
            WeekStart,
            WeeklyGoalType.DiaryLogging,
            targetDays,
            reminderEnabled: false,
            reminderTimeMinutes: null,
            timeZoneOffsetMinutes: null);

        Assert.Equal(targetDays, goal.TargetDays);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(4)]
    [InlineData(8)]
    public void Create_RejectsUnsupportedTargets(int targetDays) {
        Assert.Throws<ArgumentOutOfRangeException>(() => WeeklyGoal.Create(
            UserId.New(),
            WeekStart,
            WeeklyGoalType.DiaryLogging,
            targetDays,
            reminderEnabled: false,
            reminderTimeMinutes: null,
            timeZoneOffsetMinutes: null));
    }

    [Fact]
    public void Create_WithReminder_RequiresTimeAndOffset() {
        Assert.Multiple(
            () => Assert.Throws<ArgumentOutOfRangeException>(() => WeeklyGoal.Create(
                UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
                reminderEnabled: true, reminderTimeMinutes: null, timeZoneOffsetMinutes: 0)),
            () => Assert.Throws<ArgumentOutOfRangeException>(() => WeeklyGoal.Create(
                UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
                reminderEnabled: true, reminderTimeMinutes: 21 * 60, timeZoneOffsetMinutes: null)));
    }

    [Fact]
    public void Update_ChangesConfigurationAndResetsReminderDate() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 21 * 60, timeZoneOffsetMinutes: 240);
        goal.MarkReminderSent(new DateOnly(year: 2026, month: 8, day: 10), WeekStart.AddHours(value: 17));

        goal.Update(targetDays: 3, reminderEnabled: false, reminderTimeMinutes: null,
            timeZoneOffsetMinutes: null, modifiedAtUtc: WeekStart.AddDays(value: 1));

        Assert.Multiple(
            () => Assert.Equal(3, goal.TargetDays),
            () => Assert.False(goal.ReminderEnabled),
            () => Assert.Null(goal.ReminderTimeMinutes),
            () => Assert.Null(goal.TimeZoneOffsetMinutes),
            () => Assert.Null(goal.LastReminderLocalDate));
    }

    [Fact]
    public void Update_WithIdenticalConfiguration_PreservesReminderDateAndModificationTimestamp() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 21 * 60, timeZoneOffsetMinutes: 240);
        var reminderDate = new DateOnly(year: 2026, month: 8, day: 10);
        goal.MarkReminderSent(reminderDate, WeekStart.AddHours(value: 17));
        DateTime? modifiedAfterReminder = goal.ModifiedOnUtc;

        goal.Update(targetDays: 5, reminderEnabled: true, reminderTimeMinutes: 21 * 60,
            timeZoneOffsetMinutes: 240, modifiedAtUtc: WeekStart.AddDays(value: 1));

        Assert.Multiple(
            () => Assert.Equal(reminderDate, goal.LastReminderLocalDate),
            () => Assert.Equal(modifiedAfterReminder, goal.ModifiedOnUtc));
    }

    [Fact]
    public void Update_WhenOnlyTargetChanges_PreservesReminderDate() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 21 * 60, timeZoneOffsetMinutes: 240);
        var reminderDate = new DateOnly(year: 2026, month: 8, day: 10);
        goal.MarkReminderSent(reminderDate, WeekStart.AddHours(value: 17));

        goal.Update(targetDays: 7, reminderEnabled: true, reminderTimeMinutes: 21 * 60,
            timeZoneOffsetMinutes: 240, modifiedAtUtc: WeekStart.AddDays(value: 1));

        Assert.Multiple(
            () => Assert.Equal(7, goal.TargetDays),
            () => Assert.Equal(reminderDate, goal.LastReminderLocalDate),
            () => Assert.Equal(WeekStart.AddDays(value: 1), goal.ModifiedOnUtc));
    }

    [Fact]
    public void Update_WithUnspecifiedTimestamp_ThrowsWithoutChangingConfiguration() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null);
        var unspecified = DateTime.SpecifyKind(WeekStart.AddDays(1), DateTimeKind.Unspecified);

        Assert.Throws<ArgumentOutOfRangeException>(() => goal.Update(
            targetDays: 7,
            reminderEnabled: false,
            reminderTimeMinutes: null,
            timeZoneOffsetMinutes: null,
            modifiedAtUtc: unspecified));

        Assert.Multiple(
            () => Assert.Equal(5, goal.TargetDays),
            () => Assert.Null(goal.ModifiedOnUtc));
    }

    [Fact]
    public void MarkReminderSent_WithUnspecifiedTimestamp_ThrowsWithoutChangingReminderDate() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 21 * 60, timeZoneOffsetMinutes: 240);
        var unspecified = DateTime.SpecifyKind(WeekStart.AddHours(17), DateTimeKind.Unspecified);

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            goal.MarkReminderSent(new DateOnly(2026, 8, 10), unspecified));

        Assert.Multiple(
            () => Assert.Null(goal.LastReminderLocalDate),
            () => Assert.Null(goal.ModifiedOnUtc));
    }

    [Fact]
    public void MarkReminderSent_WithDateOutsideGoalWeek_ThrowsWithoutChangingReminderDate() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 21 * 60, timeZoneOffsetMinutes: 240);
        DateTime nextMondayUtc = WeekStart.AddDays(6).AddHours(20);

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            goal.MarkReminderSent(new DateOnly(2026, 8, 17), nextMondayUtc));

        Assert.Multiple(
            () => Assert.Null(goal.LastReminderLocalDate),
            () => Assert.Null(goal.ModifiedOnUtc));
    }

    [Fact]
    public void MarkReminderSent_WithDateThatDoesNotMatchTimestampAndOffset_Throws() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 21 * 60, timeZoneOffsetMinutes: 240);

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            goal.MarkReminderSent(new DateOnly(2026, 8, 11), WeekStart.AddHours(17)));

        Assert.Multiple(
            () => Assert.Null(goal.LastReminderLocalDate),
            () => Assert.Null(goal.ModifiedOnUtc));
    }

    [Theory]
    [InlineData(1425, 240)]
    [InlineData(1426, 240)]
    [InlineData(1439, -210)]
    [InlineData(1439, 345)]
    public void ReminderAtEndOfDay_SevenLocalDatesSurviveQuarterHourPollingAndRepeatedTicks(
        int reminderMinutes, int offset) {
        var goal = WeeklyGoal.Create(UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, 5,
            reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null);
        goal.Update(5, reminderEnabled: true, reminderMinutes, offset, WeekStart.AddDays(-1));
        var sent = new List<DateOnly>();
        for (int minute = 0; minute <= 7 * 1440; minute += 15) {
            DateTime now = WeekStart.AddMinutes(minute - offset);
            if (goal.GetDueReminderDate(now) is not { } date) {
                continue;
            }
            sent.Add(date);
            goal.MarkReminderSent(date, now);
            Assert.Null(goal.GetDueReminderDate(now));
        }

        Assert.Equal(Enumerable.Range(0, 7).Select(day => DateOnly.FromDateTime(WeekStart.AddDays(day))), sent);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(345)]
    [InlineData(-210)]
    public void ReminderAfterMidnight_TargetChangePreservesPendingScheduleAndDeliveryHistory(int offset) {
        DateTime midnight = WeekStart.AddDays(1).AddMinutes(-offset);
        var goal = WeeklyGoal.Create(UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, 5, reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null);
        goal.Update(5, reminderEnabled: true, reminderTimeMinutes: 1439, timeZoneOffsetMinutes: offset, midnight.AddHours(-2));
        goal.Update(7, reminderEnabled: true, reminderTimeMinutes: 1439, timeZoneOffsetMinutes: offset, midnight.AddMinutes(1));

        DateTime tick = midnight.AddMinutes(15);
        var due = DateOnly.FromDateTime(WeekStart);
        Assert.Equal(due, goal.GetDueReminderDate(tick));
        goal.MarkReminderSent(due, tick);
        goal.Update(3, reminderEnabled: true, reminderTimeMinutes: 1439, timeZoneOffsetMinutes: offset, tick.AddMinutes(1));
        Assert.Null(goal.GetDueReminderDate(tick.AddMinutes(2)));
    }

    [Fact]
    public void ReminderAfterMidnight_ChangingTimeOrOffsetDoesNotBackdateNewSchedule() {
        var goal = WeeklyGoal.Create(UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, 5, reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null);
        goal.Update(5, reminderEnabled: true, reminderTimeMinutes: 1438, timeZoneOffsetMinutes: 0, WeekStart);
        DateTime midnight = WeekStart.AddDays(1);
        goal.Update(5, reminderEnabled: true, reminderTimeMinutes: 1439, timeZoneOffsetMinutes: 0, midnight.AddMinutes(1));
        Assert.Null(goal.GetDueReminderDate(midnight.AddMinutes(2)));
        goal.Update(5, reminderEnabled: true, reminderTimeMinutes: 1439, timeZoneOffsetMinutes: -60, midnight.AddHours(1).AddMinutes(1));
        Assert.Null(goal.GetDueReminderDate(midnight.AddHours(1).AddMinutes(2)));
    }

    [Fact]
    public void ReminderAfterMidnight_ExcludesExpiredGraceAndNewlyEnabledSettings() {
        var goal = WeeklyGoal.Create(UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, 5,
            reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null);
        DateTime midnight = WeekStart.AddDays(1);
        goal.Update(5, reminderEnabled: true, reminderTimeMinutes: 1439, timeZoneOffsetMinutes: 0, WeekStart);
        Assert.Equal(DateOnly.FromDateTime(WeekStart), goal.GetDueReminderDate(midnight.AddMinutes(29)));
        Assert.Null(goal.GetDueReminderDate(midnight.AddMinutes(30)));

        goal.Update(5, reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null, midnight);
        goal.Update(5, reminderEnabled: true, reminderTimeMinutes: 1439, timeZoneOffsetMinutes: 0, midnight.AddMinutes(1));
        Assert.Null(goal.GetDueReminderDate(midnight.AddMinutes(2)));
    }

    [Fact]
    public void MarkReminderSent_ForAlreadyRecordedDate_IsIdempotent() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 21 * 60, timeZoneOffsetMinutes: 240);
        var reminderDate = new DateOnly(2026, 8, 10);
        goal.MarkReminderSent(reminderDate, WeekStart.AddHours(17));
        DateTime? modifiedAfterFirstCall = goal.ModifiedOnUtc;

        goal.MarkReminderSent(reminderDate, WeekStart.AddHours(18));

        Assert.Multiple(
            () => Assert.Equal(reminderDate, goal.LastReminderLocalDate),
            () => Assert.Equal(modifiedAfterFirstCall, goal.ModifiedOnUtc));
    }

    [Fact]
    public void MarkReminderSent_WhenRemindersAreDisabled_Throws() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null);

        Assert.Throws<InvalidOperationException>(() =>
            goal.MarkReminderSent(new DateOnly(2026, 8, 10), WeekStart));
    }

    [Fact]
    public void MarkReminderSent_WhenOffsetWouldOverflow_ThrowsDomainRangeError() {
        var goal = WeeklyGoal.Create(
            UserId.New(),
            new DateTime(9999, 12, 27, 0, 0, 0, DateTimeKind.Utc),
            WeeklyGoalType.DiaryLogging,
            targetDays: 5,
            reminderEnabled: true,
            reminderTimeMinutes: 0,
            timeZoneOffsetMinutes: 840);

        ArgumentOutOfRangeException exception = Assert.Throws<ArgumentOutOfRangeException>(() =>
            goal.MarkReminderSent(
                DateOnly.MaxValue,
                DateTime.SpecifyKind(DateTime.MaxValue, DateTimeKind.Utc)));

        Assert.Equal("modifiedAtUtc", exception.ParamName);
    }

    [Fact]
    public void MarkReminderSent_WhenDatePredatesGoalWeek_Throws() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 0, timeZoneOffsetMinutes: 0);

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            goal.MarkReminderSent(new DateOnly(2026, 8, 9), WeekStart.AddDays(-1)));
    }

    [Fact]
    public void MarkReminderSent_WhenPersistedReminderOffsetIsMissing_Throws() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 0, timeZoneOffsetMinutes: 0);
        typeof(WeeklyGoal).GetProperty(nameof(WeeklyGoal.TimeZoneOffsetMinutes))!.SetValue(goal, value: null);

        Assert.Throws<InvalidOperationException>(() =>
            goal.MarkReminderSent(new DateOnly(2026, 8, 10), WeekStart));
    }
}
