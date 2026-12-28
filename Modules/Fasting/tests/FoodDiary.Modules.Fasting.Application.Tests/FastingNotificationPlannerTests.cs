using System.Reflection;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Fasting.Application.Services;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using System.Globalization;

namespace FoodDiary.Modules.Fasting.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class FastingNotificationPlannerTests {
    private static readonly DateTime FixedNow = new(2026, 4, 6, 12, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData(20, 12)]
    [InlineData(12, 12)]
    [InlineData(0, 20)]
    public void CheckInReminderPlanner_PreservesStoredLegacyReferenceOrderAndDeduplication(int first, int followUp) {
        var user = User.Create("planner-legacy@example.com", "hash");
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, FixedNow.AddDays(-1));
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay,
            FixedNow.AddHours(-23), sequenceNumber: 1, targetHours: 36);
        IReadOnlyList<string> actual = FastingCheckInReminderPlanner.GetDueReferenceIds(occurrence, checkIns: null, FixedNow,
            FastingReminderSchedule.FromStoredHours(first, followUp));
        string[] expected = [.. new[] { first, followUp }.Distinct().Order().Select(hour => string.Create(
            CultureInfo.InvariantCulture, $"fasting-check-in-reminder:{occurrence.Id.Value}:{hour}"))];
        Assert.Equal(expected, actual);
    }

    [Fact]
    public void CheckInReminderPlanner_WhenNoCheckInAndThresholdElapsed_ReturnsDueReferenceIds() {
        var user = User.Create("planner-reminders@example.com", "hash");
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, FixedNow.AddDays(-1));
        var occurrence = FastingOccurrence.Create(
            plan.Id,
            user.Id,
            FastingOccurrenceKind.FastDay,
            FixedNow.AddHours(-21),
            sequenceNumber: 1,
            targetHours: 36);
        AttachNavigation(occurrence, plan);

        IReadOnlyList<string> referenceIds = FastingCheckInReminderPlanner.GetDueReferenceIds(
            occurrence,
            checkIns: null,
            FixedNow, FastingReminderSchedule.FromStoredHours(user.FastingCheckInReminderHours, user.FastingCheckInFollowUpReminderHours));

        Assert.Equal(
            [
                string.Create(CultureInfo.InvariantCulture, $"fasting-check-in-reminder:{occurrence.Id.Value}:{user.FastingCheckInReminderHours}"),
                string.Create(CultureInfo.InvariantCulture, $"fasting-check-in-reminder:{occurrence.Id.Value}:{user.FastingCheckInFollowUpReminderHours}"),
            ],
            referenceIds);
    }

    [Fact]
    public void CheckInReminderPlanner_WhenOccurrenceHasCheckIn_ReturnsNoReferenceIds() {
        var user = User.Create("planner-existing-check-in@example.com", "hash");
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, FixedNow.AddDays(-1));
        var occurrence = FastingOccurrence.Create(
            plan.Id,
            user.Id,
            FastingOccurrenceKind.FastDay,
            FixedNow.AddHours(-21),
            sequenceNumber: 1,
            targetHours: 36);
        var checkIn = FastingCheckIn.Create(occurrence.Id, user.Id, 3, 3, 3, ["ok"], notes: null, FixedNow);
        AttachNavigation(occurrence, plan);

        IReadOnlyList<string> referenceIds = FastingCheckInReminderPlanner.GetDueReferenceIds(
            occurrence,
            [checkIn],
            FixedNow, FastingReminderSchedule.FromStoredHours(user.FastingCheckInReminderHours, user.FastingCheckInFollowUpReminderHours));

        Assert.Empty(referenceIds);
    }

    [Fact]
    public void CheckInReminderPlanner_WhenOccurrenceStartsInFuture_ReturnsNoReferenceIds() {
        var user = User.Create("planner-future-reminder@example.com", "hash");
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, FixedNow.AddHours(1));
        var occurrence = FastingOccurrence.Create(
            plan.Id,
            user.Id,
            FastingOccurrenceKind.FastDay,
            FixedNow.AddHours(1),
            sequenceNumber: 1,
            targetHours: 36);
        AttachNavigation(occurrence, plan);

        IReadOnlyList<string> referenceIds = FastingCheckInReminderPlanner.GetDueReferenceIds(
            occurrence,
            checkIns: null,
            FixedNow, FastingReminderSchedule.FromStoredHours(user.FastingCheckInReminderHours, user.FastingCheckInFollowUpReminderHours));

        Assert.Empty(referenceIds);
    }

    [Fact]
    public void Intermittent_ReachesOneTargetWithoutStartingAnotherPhase() {
        var user = User.Create("planner-intermittent@example.com", "hash");
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, FixedNow, 1, 16);
        occurrence.UpdateCheckIn(2, 4, 4, [], checkInNotes: null, FixedNow.AddHours(1));
        DateTime target = FixedNow.AddHours(16);
        IReadOnlyList<FastingNotificationCandidate> Due(DateTime now) =>
            FastingNotificationCandidatePlanner.GetDueNotifications(occurrence, plan, checkIns: null, now, FastingReminderSchedule.Default);

        Assert.Empty(Due(target.AddTicks(-1)));
        FastingNotificationCandidate candidate = Assert.Single(Due(target));
        Assert.Multiple(
            () => Assert.Equal(NotificationTypes.FastingCompleted, candidate.Type),
            () => Assert.Equal($"fasting-completed:{occurrence.Id.Value}", candidate.ReferenceId),
            () => Assert.Equal("FastingWindow", candidate.OccurrenceKind));
        occurrence.AdvanceNotificationProgress(target);
        Assert.Empty(Due(target));
        Assert.Empty(Due(FixedNow.AddHours(24)));
        Assert.Empty(Due(FixedNow.AddHours(40)));
        Assert.Empty(Due(FixedNow.AddDays(92)));
    }

    [Theory]
    [InlineData(FastingOccurrenceKind.EatingWindow)]
    [InlineData(FastingOccurrenceKind.EatDay)]
    public void Eating_NeverSchedulesFastingCheckInsOrTargets(FastingOccurrenceKind kind) {
        var user = User.Create("planner-eating@example.com", "hash");
        FastingPlan plan = kind == FastingOccurrenceKind.EatDay
            ? FastingPlan.CreateCyclic(user.Id, 1, 1, 16, 8, FixedNow.Date, FixedNow)
            : FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, kind, FixedNow, 2, 8);
        var reminders = FastingReminderSchedule.FromStoredHours(1, 2);

        Assert.Empty(FastingCheckInReminderPlanner.GetDueReferenceIds(
            occurrence, checkIns: null, FixedNow.AddHours(1), reminders));
        Assert.Empty(FastingNotificationCandidatePlanner.GetDueNotifications(
            occurrence, plan, checkIns: null, FixedNow.AddHours(1), reminders));
        Assert.Empty(FastingNotificationCandidatePlanner.GetDueNotifications(
            occurrence, plan, checkIns: null, FixedNow.AddHours(8), reminders));
    }

    [Fact]
    public void CyclicFastingDay_PreservesBothCheckInAndTarget() {
        var user = User.Create("planner-cyclic@example.com", "hash");
        var plan = FastingPlan.CreateCyclic(user.Id, 1, 1, 16, 8, FixedNow.Date, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var reminders = FastingReminderSchedule.FromStoredHours(1, 2);

        Assert.Equal(NotificationTypes.FastingCheckInReminder, Assert.Single(FastingNotificationCandidatePlanner.GetDueNotifications(
            occurrence, plan, checkIns: null, FixedNow.AddHours(1), reminders)).Type);
        occurrence.AdvanceNotificationProgress(FixedNow.AddHours(2));
        Assert.Equal(NotificationTypes.FastingCompleted, Assert.Single(FastingNotificationCandidatePlanner.GetDueNotifications(
            occurrence, plan, checkIns: null, FixedNow.AddHours(24), reminders)).Type);
    }

    [Fact]
    public void NotificationPlanner_AfterCleanup_DoesNotRepeatCompletionOrReminders() {
        var user = User.Create("reminder-progress@example.com", "hash");
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow, 1, 36);
        var reminders = FastingReminderSchedule.FromStoredHours(12, 20);
        occurrence.AdvanceNotificationProgress(FixedNow.AddHours(12));
        FastingNotificationCandidate followUp = Assert.Single(FastingNotificationCandidatePlanner.GetDueNotifications(
            occurrence, plan, checkIns: null, FixedNow.AddHours(20), reminders));
        Assert.Equal($"fasting-check-in-reminder:{occurrence.Id.Value}:20", followUp.ReferenceId);
        occurrence.AdvanceNotificationProgress(FixedNow.AddHours(20));
        FastingNotificationCandidate completion = Assert.Single(FastingNotificationCandidatePlanner.GetDueNotifications(
            occurrence, plan, checkIns: null, FixedNow.AddHours(36), reminders));
        Assert.Equal(NotificationTypes.FastingCompleted, completion.Type);
        occurrence.AdvanceNotificationProgress(FixedNow.AddHours(36));
        Assert.Empty(FastingNotificationCandidatePlanner.GetDueNotifications(occurrence, plan, checkIns: null, FixedNow.AddHours(37), reminders));
        Assert.Throws<ArgumentOutOfRangeException>(() => occurrence.AdvanceNotificationProgress(FixedNow));
    }

    [Fact]
    public void NotificationPlanner_WhenEntireExtendedOccurrenceIsStale_SuppressesAllPastDeadlines() {
        var user = User.Create("stale@example.com", "hash");
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow, 1, 36);
        Assert.Empty(FastingNotificationCandidatePlanner.GetDueNotifications(
            occurrence, plan, checkIns: null, FixedNow.AddHours(60), FastingReminderSchedule.Default));
    }

    [Fact]
    public void NotificationTiming_CatchesUpOnlyAnUnprocessedTargetWithinOneDay() {
        var timing = new FastingNotificationTiming(FixedNow, ProcessedThroughUtc: null, 16, HasCheckIn: true);
        DateTime target = FixedNow.AddHours(16);

        Assert.False(timing.MayBeDue(FastingReminderSchedule.Default, target.AddTicks(-1)));
        Assert.True(timing.MayBeDue(FastingReminderSchedule.Default, target));
        Assert.True(timing.MayBeDue(FastingReminderSchedule.Default, target.AddDays(1).AddTicks(-1)));
        Assert.False(timing.MayBeDue(FastingReminderSchedule.Default, target.AddDays(1)));
        FastingNotificationTiming processed = timing with { ProcessedThroughUtc = target };
        Assert.False(processed.MayBeDue(FastingReminderSchedule.Default, FixedNow.AddHours(24)));
    }

    private static void AttachNavigation(FastingOccurrence occurrence, FastingPlan plan) {
        SetPrivateProperty(occurrence, nameof(FastingOccurrence.Plan), plan);
    }

    private static void SetPrivateProperty<TTarget, TValue>(TTarget target, string propertyName, TValue value) {
        PropertyInfo? property = typeof(TTarget).GetProperty(
            propertyName,
            BindingFlags.Instance |
            BindingFlags.Public |
            BindingFlags.NonPublic);
        Assert.NotNull(property);
        property!.SetValue(target, value);
    }
}
