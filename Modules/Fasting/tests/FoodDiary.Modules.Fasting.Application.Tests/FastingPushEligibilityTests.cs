using FoodDiary.Modules.Fasting.Application.Abstractions.Common;
using FoodDiary.Modules.Fasting.Application.Services;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class FastingPushEligibilityTests {
    private static readonly DateTime Start = new(2026, 1, 1, 9, 30, 0, DateTimeKind.Utc);
    private readonly UserId _user = UserId.New();
    private readonly FastingOccurrenceId _occurrence = FastingOccurrenceId.New();
    private readonly IFastingOccurrenceReadModelRepository _reader = Substitute.For<IFastingOccurrenceReadModelRepository>();
    private readonly IUserFastingReminderReadService _reminders = Substitute.For<IUserFastingReminderReadService>();

    [Theory]
    [InlineData(15, false)]
    [InlineData(16, true)]
    [InlineData(24, true)]
    [InlineData(40, false)]
    public async Task Intermittent_AllowsOnlyTheCurrentTargetAndRejectsQueuedPhaseChanges(int hours, bool targetDue) {
        var state = new FastingNotificationState(_occurrence, Start, FastingOccurrenceKind.FastingWindow, 16, 0, HasCheckIn: false);
        _reader.GetActiveNotificationStateAsync(_user, Arg.Any<CancellationToken>()).Returns(state);
        var eligibility = new FastingPushEligibility(_reader, _reminders);
        DateTime now = Start.AddHours(hours);
        bool eating = await eligibility.IsCurrentAsync(_user, NotificationTypes.EatingWindowStarted,
            $"eating-window-started:{_occurrence.Value}:1", now, CancellationToken.None);
        bool fasting = await eligibility.IsCurrentAsync(_user, NotificationTypes.FastingWindowStarted,
            $"fasting-window-started:{_occurrence.Value}:2", now, CancellationToken.None);
        bool completion = await eligibility.IsCurrentAsync(_user, NotificationTypes.FastingCompleted,
            $"fasting-completed:{_occurrence.Value}", now, CancellationToken.None);

        Assert.False(eating);
        Assert.False(fasting);
        Assert.Equal(targetDue, completion);
    }

    [Theory]
    [InlineData(FastingOccurrenceKind.EatingWindow)]
    [InlineData(FastingOccurrenceKind.EatDay)]
    public async Task Eating_RejectsEvenMatchingCheckInAndCompletionReferences(FastingOccurrenceKind kind) {
        var state = new FastingNotificationState(_occurrence, Start, kind, 8, 0, HasCheckIn: false);
        _reader.GetActiveNotificationStateAsync(_user, Arg.Any<CancellationToken>()).Returns(state);
        _reminders.GetReminderSettingsAsync(Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<UserId, UserFastingReminderModel> { [_user] = new(1, 2) });
        var eligibility = new FastingPushEligibility(_reader, _reminders);

        Assert.False(await eligibility.IsCurrentAsync(_user, NotificationTypes.FastingCheckInReminder,
            $"fasting-check-in-reminder:{_occurrence.Value}:1", Start.AddHours(1), CancellationToken.None));
        Assert.False(await eligibility.IsCurrentAsync(_user, NotificationTypes.FastingCompleted,
            $"fasting-completed:{_occurrence.Value}", Start.AddHours(8), CancellationToken.None));
    }

    [Fact]
    public async Task Completion_RejectsEarlierDurationAndExpiredTarget() {
        var state = new FastingNotificationState(_occurrence, Start, FastingOccurrenceKind.FastDay, 36, 1, HasCheckIn: false);
        _reader.GetActiveNotificationStateAsync(_user, Arg.Any<CancellationToken>()).Returns(state);
        var eligibility = new FastingPushEligibility(_reader, _reminders);
        string original = $"fasting-completed:{_occurrence.Value}";
        string revised = $"{original}:1";
        Task<bool> CurrentAsync(string id, int hour) => eligibility.IsCurrentAsync(
            _user, NotificationTypes.FastingCompleted, id, Start.AddHours(hour), CancellationToken.None);

        Assert.False(await CurrentAsync(original, 36));
        Assert.False(await CurrentAsync(revised, 35));
        Assert.True(await CurrentAsync(revised, 36));
        Assert.False(await CurrentAsync(revised, 60));
    }

    [Fact]
    public async Task CheckIn_RequiresCurrentScheduleAndStillMissingEntry() {
        var state = new FastingNotificationState(_occurrence, Start, FastingOccurrenceKind.FastDay, 36, 0, HasCheckIn: false);
        _reader.GetActiveNotificationStateAsync(_user, Arg.Any<CancellationToken>()).Returns(state);
        _reminders.GetReminderSettingsAsync(Arg.Any<IReadOnlyCollection<UserId>>(), Arg.Any<CancellationToken>())
            .Returns(new Dictionary<UserId, UserFastingReminderModel> { [_user] = new(12, 20) });
        var eligibility = new FastingPushEligibility(_reader, _reminders);
        Task<bool> CurrentAsync(string suffix) => eligibility.IsCurrentAsync(_user, NotificationTypes.FastingCheckInReminder,
            $"fasting-check-in-reminder:{_occurrence.Value}:{suffix}", Start.AddHours(13), CancellationToken.None);

        Assert.True(await CurrentAsync("12"));
        Assert.False(await CurrentAsync("10"));
        _reader.GetActiveNotificationStateAsync(_user, Arg.Any<CancellationToken>()).Returns(state with { HasCheckIn = true });
        Assert.False(await CurrentAsync("12"));
    }
}
