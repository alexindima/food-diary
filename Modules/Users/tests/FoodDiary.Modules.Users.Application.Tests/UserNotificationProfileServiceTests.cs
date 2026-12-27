using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class UserNotificationProfileServiceTests {
    [Fact]
    public async Task WeeklyPush_IsIndependentOfAnalysisConsentAndPreservedByOtherUpdates() {
        var user = User.Create("settings@example.test", "hash");
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        lookup.GetByIdAsync(user.Id, Arg.Any<CancellationToken>()).Returns(user);
        var service = new UserNotificationProfileService(lookup, Substitute.For<IUserWriteRepository>());
        Assert.False(user.Preferences.WeeklyAnalysisPushEnabled);
        Result<UserNotificationProfileModel> result = await service.UpdatePreferencesAsync(user.Id,
            new UserNotificationPreferenceUpdate(WeeklyAnalysisPushEnabled: true));
        Assert.True(result.Value.WeeklyAnalysisPushEnabled);
        Assert.Null(user.WeeklyAnalysisConsentId);
        result = await service.UpdatePreferencesAsync(user.Id, new UserNotificationPreferenceUpdate(PushNotificationsEnabled: false));
        Assert.True(result.Value.WeeklyAnalysisPushEnabled);
        Assert.False(result.Value.PushNotificationsEnabled);
        Assert.Null(user.WeeklyAnalysisConsentId);
    }

    [Fact]
    public async Task UpdatePreferencesAsync_PartialChangeLoadsOneUserAndPreservesUnrelatedPreferences() {
        var user = User.Create("preferences@example.test", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(new FastingReminderDelayUpdate(FollowUpHours: 36),
            Language: "ru", SocialPushNotificationsEnabled: false, MeasurementSystem: "imperial",
            PersonalReminders: new PersonalReminderUpdate(WeightReminderEnabled: true, WeightReminderMinuteOfDay: 600)));
        using var cancellation = new CancellationTokenSource();
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        lookup.GetByIdAsync(user.Id, cancellation.Token).Returns(user);
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        var service = new UserNotificationProfileService(lookup, writer);

        Result<UserNotificationProfileModel> result = await service.UpdatePreferencesAsync(user.Id,
            new UserNotificationPreferenceUpdate(PushNotificationsEnabled: true,
                ReminderDelays: new FastingReminderDelayUpdate(FirstHours: 24),
                PersonalReminders: new PersonalReminderUpdate(MealReminderEnabled: true, MealReminderMinuteOfDay: 735)),
            cancellation.Token);

        ResultAssert.Success(result);
        await lookup.Received(1).GetByIdAsync(user.Id, cancellation.Token);
        await writer.Received(1).UpdateAsync(user, cancellation.Token);
        Assert.Multiple(
            () => Assert.True(result.Value.PushNotificationsEnabled),
            () => Assert.False(result.Value.SocialPushNotificationsEnabled),
            () => Assert.Equal(24, result.Value.FastingCheckInReminderHours),
            () => Assert.Equal(36, result.Value.FastingCheckInFollowUpReminderHours),
            () => Assert.True(result.Value.MealReminderEnabled),
            () => Assert.Equal(735, result.Value.MealReminderMinuteOfDay),
            () => Assert.True(result.Value.WeightReminderEnabled),
            () => Assert.Equal(600, result.Value.WeightReminderMinuteOfDay),
            () => Assert.Equal("ru", user.Language),
            () => Assert.Equal("imperial", user.MeasurementSystem));
    }

    [Theory]
    [InlineData(20, null)]
    [InlineData(null, 11)]
    public async Task UpdatePreferencesAsync_ConflictingDelayRejectsTheEntireChangeBeforeWriting(int? first, int? followUp) {
        var user = User.Create("reminder-order@example.test", "hash");
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        lookup.GetByIdAsync(user.Id, Arg.Any<CancellationToken>()).Returns(user);
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        var service = new UserNotificationProfileService(lookup, writer);
        var update = new UserNotificationPreferenceUpdate(PushNotificationsEnabled: true,
            ReminderDelays: new FastingReminderDelayUpdate(first, followUp),
            PersonalReminders: new PersonalReminderUpdate(MealReminderEnabled: true));

        Result<UserNotificationProfileModel> result = await service.UpdatePreferencesAsync(user.Id, update, CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Multiple(
            () => Assert.Equal("Field FastingCheckInFollowUpReminderHours is invalid: Follow-up reminder hour must be greater than the first reminder hour.", result.Error.Message),
            () => Assert.False(user.PushNotificationsEnabled),
            () => Assert.False(user.Preferences.MealReminderEnabled),
            () => Assert.Null(user.Preferences.ModifiedOnUtc));
        await writer.DidNotReceiveWithAnyArgs().UpdateAsync(default!, default);
    }

    [Fact]
    public async Task UpdatePreferencesAsync_WhenUserIsMissing_ReturnsFailureWithoutWriting() {
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        var service = new UserNotificationProfileService(Substitute.For<IUserLookupRepository>(), writer);

        Result<UserNotificationProfileModel> result = await service.UpdatePreferencesAsync(
            UserId.New(),
            new UserNotificationPreferenceUpdate(),
            CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
        await writer.DidNotReceiveWithAnyArgs().UpdateAsync(default!, default);
    }
}
