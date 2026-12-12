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
    public void IntermittentNotificationPlanner_WhenWindowsAreDue_ReturnsEatingAndFastingWindowPlans() {
        var user = User.Create("planner-intermittent@example.com", "hash");
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, FixedNow.AddDays(-2));
        var occurrence = FastingOccurrence.Create(
            plan.Id,
            user.Id,
            FastingOccurrenceKind.FastDay,
            FixedNow.AddHours(-25),
            sequenceNumber: 1,
            targetHours: 16);
        AttachNavigation(occurrence, plan);

        IReadOnlyList<FastingWindowNotificationPlan> plans =
            FastingIntermittentNotificationPlanner.GetDueNotifications(occurrence, plan, FixedNow);

        Assert.Collection(
            plans,
            first => {
                Assert.Equal(NotificationTypes.EatingWindowStarted, first.Type);
                Assert.Equal($"eating-window-started:{occurrence.Id.Value}:1", first.ReferenceId);
            },
            second => {
                Assert.Equal(NotificationTypes.FastingWindowStarted, second.Type);
                Assert.Equal($"fasting-window-started:{occurrence.Id.Value}:2", second.ReferenceId);
            });
    }

    [Fact]
    public void IntermittentNotificationPlanner_AfterLongGap_OnlyVisitsLastCycleAndRespectsProgress() {
        var user = User.Create("bounded@example.com", "hash");
        DateTime start = new(2026, 3, 28, 16, 0, 0, DateTimeKind.Utc);
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, start);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, start, 1, 16);
        DateTime boundary = start.AddDays(92);
        IReadOnlyList<FastingWindowNotificationPlan> due =
            FastingIntermittentNotificationPlanner.GetDueNotifications(occurrence, plan, boundary);

        Assert.Equal(
            [$"eating-window-started:{occurrence.Id.Value}:92", $"fasting-window-started:{occurrence.Id.Value}:93"],
            due.Select(item => item.ReferenceId), StringComparer.Ordinal);
        occurrence.AdvanceNotificationProgress(boundary);
        Assert.Empty(FastingIntermittentNotificationPlanner.GetDueNotifications(occurrence, plan, boundary));
        Assert.Empty(FastingIntermittentNotificationPlanner.GetDueNotifications(occurrence, plan, boundary.AddHours(16).AddTicks(-1)));
        FastingWindowNotificationPlan next = Assert.Single(
            FastingIntermittentNotificationPlanner.GetDueNotifications(occurrence, plan, boundary.AddHours(16)));
        Assert.Equal($"eating-window-started:{occurrence.Id.Value}:93", next.ReferenceId);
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
    public void IntermittentNotificationPlanner_WhenWindowConfigMissing_ReturnsNoPlans() {
        var user = User.Create("planner-missing-window@example.com", "hash");
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, FixedNow.AddDays(-2));
        SetPrivateProperty<FastingPlan, int?>(plan, nameof(FastingPlan.IntermittentEatingWindowHours), value: null);
        var occurrence = FastingOccurrence.Create(
            plan.Id,
            user.Id,
            FastingOccurrenceKind.FastDay,
            FixedNow.AddHours(-25),
            sequenceNumber: 1,
            targetHours: 16);
        AttachNavigation(occurrence, plan);

        IReadOnlyList<FastingWindowNotificationPlan> plans =
            FastingIntermittentNotificationPlanner.GetDueNotifications(occurrence, plan, FixedNow);

        Assert.Empty(plans);
    }

    [Fact]
    public void IntermittentNotificationPlanner_WhenOccurrenceStartsInFuture_ReturnsNoPlans() {
        var user = User.Create("planner-future-window@example.com", "hash");
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, FixedNow.AddHours(1));
        var occurrence = FastingOccurrence.Create(
            plan.Id,
            user.Id,
            FastingOccurrenceKind.FastDay,
            FixedNow.AddHours(1),
            sequenceNumber: 1,
            targetHours: 16);
        AttachNavigation(occurrence, plan);

        IReadOnlyList<FastingWindowNotificationPlan> plans =
            FastingIntermittentNotificationPlanner.GetDueNotifications(occurrence, plan, FixedNow);

        Assert.Empty(plans);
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
