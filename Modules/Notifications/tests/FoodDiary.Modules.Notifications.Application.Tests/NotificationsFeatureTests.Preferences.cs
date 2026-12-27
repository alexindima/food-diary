using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Notifications.Application.Commands.UpdateNotificationPreferences;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotificationPreferences;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Notifications.Application.Tests;

public partial class NotificationsFeatureTests {

    [Fact]
    public async Task UpdateNotificationPreferences_UpdatesUserAndWritesAuditLog() {
        User user = CreateUser(email: "notifications@example.com");
        var auditLogger = new RecordingAuditLogger();
        var handler = new UpdateNotificationPreferencesCommandHandler(CreateNotificationPreferencesService(user), auditLogger, CreateNotificationUserAccessService(user));

        Result<NotificationPreferencesModel> result = await handler.Handle(
            new UpdateNotificationPreferencesCommand(user.Id.Value, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: false, SocialPushNotificationsEnabled: true, 12, 20),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(user.PushNotificationsEnabled);
        Assert.False(user.FastingPushNotificationsEnabled);
        Assert.True(user.SocialPushNotificationsEnabled);
        Assert.Equal(12, user.FastingCheckInReminderHours);
        Assert.Equal(20, user.FastingCheckInFollowUpReminderHours);
        Assert.Equal("notifications.preferences.updated", auditLogger.Action);
        Assert.Equal(user.Id, auditLogger.ActorId);
        Assert.Contains("push=True", auditLogger.Details, StringComparison.Ordinal);
        Assert.Contains("fasting=False", auditLogger.Details, StringComparison.Ordinal);
        Assert.Contains("social=True", auditLogger.Details, StringComparison.Ordinal);
        Assert.Contains("fastingReminder=12", auditLogger.Details, StringComparison.Ordinal);
        Assert.Contains("fastingReminderFollowUp=20", auditLogger.Details, StringComparison.Ordinal);
    }

    [Theory]
    [InlineData(4, 2)]
    [InlineData(12, 12)]
    public async Task UpdateNotificationPreferences_WithLegacyFastingDelays_OnlyValidatesEditedDelays(int first, int followUp) {
        User user = CreateUser(email: "legacy-reminders@example.com");
        typeof(UserPreferences).GetProperty(nameof(UserPreferences.FastingCheckInReminderHours))!.SetValue(user.Preferences, first);
        typeof(UserPreferences).GetProperty(nameof(UserPreferences.FastingCheckInFollowUpReminderHours))!.SetValue(user.Preferences, followUp);
        var handler = new UpdateNotificationPreferencesCommandHandler(
            CreateNotificationPreferencesService(user), new RecordingAuditLogger(), CreateNotificationUserAccessService(user));
        var command = new UpdateNotificationPreferencesCommand(user.Id.Value, PushNotificationsEnabled: true,
            FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, FastingCheckInReminderHours: null,
            FastingCheckInFollowUpReminderHours: null, MealReminderEnabled: true);

        Result<NotificationPreferencesModel> result = await handler.Handle(command, CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(result.Value.PushNotificationsEnabled);
        Assert.True(result.Value.MealReminderEnabled);
        Assert.Equal(first, result.Value.FastingCheckInReminderHours);
        Assert.Equal(followUp, result.Value.FastingCheckInFollowUpReminderHours);
        Result<NotificationPreferencesModel> rejected = await handler.Handle(
            command with { FastingCheckInReminderHours = first + 1, MealReminderEnabled = false }, CancellationToken.None);
        ResultAssert.Failure(rejected);
        Assert.Equal("Validation.Invalid", rejected.Error.Code);
        Assert.True(user.Preferences.MealReminderEnabled);
    }

    [Fact]
    public async Task UpdateNotificationPreferences_WhenPartialReminderUpdateWouldInvertOrder_ReturnsValidationFailure() {
        User user = CreateUser(email: "partial-reminders@example.com");
        var auditLogger = new RecordingAuditLogger();
        var handler = new UpdateNotificationPreferencesCommandHandler(CreateNotificationPreferencesService(user), auditLogger, CreateNotificationUserAccessService(user));

        Result<NotificationPreferencesModel> result = await handler.Handle(
            new UpdateNotificationPreferencesCommand(user.Id.Value, PushNotificationsEnabled: null, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, 20, FastingCheckInFollowUpReminderHours: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Equal(12, user.FastingCheckInReminderHours);
        Assert.Equal(20, user.FastingCheckInFollowUpReminderHours);
        Assert.Equal(string.Empty, auditLogger.Action);
    }

    [Fact]
    public async Task UpdateNotificationPreferences_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new UpdateNotificationPreferencesCommandHandler(
            CreateNotificationPreferencesService(CreateUser()),
            new RecordingAuditLogger(),
            CreateNotificationUserAccessService(CreateUser()));

        Result<NotificationPreferencesModel> result = await handler.Handle(
            new UpdateNotificationPreferencesCommand(Guid.Empty, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, FastingCheckInReminderHours: null, FastingCheckInFollowUpReminderHours: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task UpdateNotificationPreferences_WhenUserDeleted_ReturnsFailure() {
        var userId = UserId.New();
        var auditLogger = new RecordingAuditLogger();
        var handler = new UpdateNotificationPreferencesCommandHandler(
            CreateNotificationPreferencesService(CreateDeletedUser(userId)),
            auditLogger,
            CreateNotificationUserAccessService(CreateDeletedUser(userId)));

        Result<NotificationPreferencesModel> result = await handler.Handle(
            new UpdateNotificationPreferencesCommand(userId.Value, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, FastingCheckInReminderHours: null, FastingCheckInFollowUpReminderHours: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.Equal(string.Empty, auditLogger.Action);
    }

    [Fact]
    public async Task UpdateNotificationPreferences_WhenUpdateServiceFails_ReturnsFailureWithoutAuditLog() {
        User user = CreateUser(email: "update-preferences-failure@example.com");
        Error error = Errors.Validation.Invalid("Notifications", "Could not update preferences.");
        IUserNotificationProfileService preferencesService = Substitute.For<IUserNotificationProfileService>();
        preferencesService
            .UpdatePreferencesAsync(user.Id, Arg.Any<UserNotificationPreferenceUpdate>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<UserNotificationProfileModel>(error)));
        RecordingAuditLogger auditLogger = new();
        var handler = new UpdateNotificationPreferencesCommandHandler(preferencesService, auditLogger, Substitute.For<ICurrentUserAccessService>());

        Result<NotificationPreferencesModel> result = await handler.Handle(
            new UpdateNotificationPreferencesCommand(user.Id.Value, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, FastingCheckInReminderHours: null, FastingCheckInFollowUpReminderHours: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal(error, result.Error);
        Assert.Equal(string.Empty, auditLogger.Action);
    }

    [Fact]
    public async Task UpdateNotificationPreferences_WhenUserDisappearsAfterAccessCheck_DoesNotWriteOrAudit() {
        User user = CreateUser();
        IUserLookupRepository lookup = Substitute.For<IUserLookupRepository>();
        IUserWriteRepository writer = Substitute.For<IUserWriteRepository>();
        var audit = new RecordingAuditLogger();
        var handler = new UpdateNotificationPreferencesCommandHandler(
            new UserNotificationProfileService(lookup, writer), audit, CreateNotificationUserAccessService(user));

        Result<NotificationPreferencesModel> result = await handler.Handle(
            new UpdateNotificationPreferencesCommand(user.Id.Value, PushNotificationsEnabled: true,
                FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null,
                FastingCheckInReminderHours: 20, FastingCheckInFollowUpReminderHours: null), CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
        await lookup.Received(1).GetByIdAsync(user.Id, Arg.Any<CancellationToken>());
        await writer.DidNotReceiveWithAnyArgs().UpdateAsync(default!, default);
        Assert.Equal(string.Empty, audit.Action);
    }

    [Fact]
    public async Task UpdateNotificationPreferences_WhenAccessFails_DoesNotUpdateOrAudit() {
        var userId = UserId.New();
        Error error = AuthenticationErrors.InvalidToken;
        IUserNotificationProfileService preferencesService = Substitute.For<IUserNotificationProfileService>();
        ICurrentUserAccessService accessService = Substitute.For<ICurrentUserAccessService>();
        accessService.EnsureCanAccessAsync(userId, Arg.Any<CancellationToken>()).Returns(Task.FromResult<Error?>(error));
        RecordingAuditLogger auditLogger = new();
        var handler = new UpdateNotificationPreferencesCommandHandler(preferencesService, auditLogger, accessService);

        Result<NotificationPreferencesModel> result = await handler.Handle(
            new UpdateNotificationPreferencesCommand(userId.Value, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, FastingCheckInReminderHours: null, FastingCheckInFollowUpReminderHours: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal(error, result.Error);
        Assert.Equal(string.Empty, auditLogger.Action);
        await preferencesService.DidNotReceive().UpdatePreferencesAsync(Arg.Any<UserId>(), Arg.Any<UserNotificationPreferenceUpdate>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task GetNotificationPreferences_WhenProfileMissing_ReturnsAccessFailure() {
        IUserNotificationProfileReadService userProfileService = Substitute.For<IUserNotificationProfileReadService>();
        userProfileService.GetAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<UserNotificationProfileModel>(AuthenticationErrors.InvalidToken)));
        var handler = new GetNotificationPreferencesQueryHandler(userProfileService, Substitute.For<ICurrentUserAccessService>());
        Result<NotificationPreferencesModel> result = await handler.Handle(new GetNotificationPreferencesQuery(UserId.New().Value), CancellationToken.None);
        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetNotificationPreferences_WithDeletedUser_ReturnsAccountDeleted() {
        User user = CreateUser(email: "deleted-notifications@example.com");
        user.DeleteAccount(DateTime.UtcNow);
        var handler = new GetNotificationPreferencesQueryHandler(CreateNotificationProfileService(user), CreateNotificationUserAccessService(user));

        Result<NotificationPreferencesModel> result = await handler.Handle(new GetNotificationPreferencesQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task GetNotificationPreferences_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new GetNotificationPreferencesQueryHandler(
            CreateNotificationProfileService(CreateUser()),
            CreateNotificationUserAccessService(CreateUser()));

        Result<NotificationPreferencesModel> result = await handler.Handle(new GetNotificationPreferencesQuery(Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }
}
