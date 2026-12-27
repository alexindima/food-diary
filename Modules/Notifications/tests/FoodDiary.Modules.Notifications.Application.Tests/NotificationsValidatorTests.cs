using System.Buffers.Text;
using FluentValidation.TestHelper;
using FoodDiary.Modules.Notifications.Application.Commands.ScheduleTestNotification;
using FoodDiary.Modules.Notifications.Application.Commands.UpdateNotificationPreferences;
using FoodDiary.Modules.Notifications.Application.Commands.UpsertWebPushSubscription;

namespace FoodDiary.Modules.Notifications.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class NotificationsValidatorTests {
    [Fact]
    public async Task PushSubscriptionRejectsUnusableKeysBeforePersistenceAsync() {
        var validator = new UpsertWebPushSubscriptionCommandValidator();
        var valid = new UpsertWebPushSubscriptionCommand(Guid.NewGuid(), "https://push.example.com/device",
            PushTestKeys.PublicKey, PushTestKeys.Auth, ExpirationTimeUtc: null, Locale: null, UserAgent: null);
        (await validator.TestValidateAsync(valid)).ShouldNotHaveAnyValidationErrors();

        (await validator.TestValidateAsync(valid with { Auth = "short" }))
            .ShouldHaveValidationErrorFor(command => command.Auth);

        byte[] invalidPoint = new byte[65];
        invalidPoint[0] = 4;
        foreach (UpsertWebPushSubscriptionCommand invalid in new[] {
            valid with { P256Dh = "short" },
            valid with { P256Dh = Base64Url.EncodeToString(invalidPoint) },
            valid with { P256Dh = new string('!', PushTestKeys.PublicKey.Length) },
        }) {
            (await validator.TestValidateAsync(invalid)).ShouldHaveValidationErrorFor(command => command.P256Dh);
        }
    }

    [Fact]
    public async Task UpsertWebPushSubscription_WithRequiredFieldsMissing_HasErrors() {
        var validator = new UpsertWebPushSubscriptionCommandValidator();

        TestValidationResult<UpsertWebPushSubscriptionCommand> result = await validator.TestValidateAsync(
            new UpsertWebPushSubscriptionCommand(UserId: null, "", "", "", ExpirationTimeUtc: null, Locale: null, UserAgent: null));

        result.ShouldHaveValidationErrorFor(command => command.UserId);
        result.ShouldHaveValidationErrorFor(command => command.Endpoint);
        result.ShouldHaveValidationErrorFor(command => command.P256Dh);
        result.ShouldHaveValidationErrorFor(command => command.Auth);
    }

    [Fact]
    public async Task UpsertWebPushSubscription_WithLongOptionalFields_HasErrors() {
        var validator = new UpsertWebPushSubscriptionCommandValidator();

        TestValidationResult<UpsertWebPushSubscriptionCommand> result = await validator.TestValidateAsync(
            new UpsertWebPushSubscriptionCommand(
                Guid.NewGuid(),
                new string('e', 2049),
                new string('p', 513),
                new string('a', 513),
                ExpirationTimeUtc: null,
                new string('l', 17),
                new string('u', 513)));

        result.ShouldHaveValidationErrorFor(command => command.Endpoint);
        result.ShouldHaveValidationErrorFor(command => command.P256Dh);
        result.ShouldHaveValidationErrorFor(command => command.Auth);
        result.ShouldHaveValidationErrorFor(command => command.Locale);
        result.ShouldHaveValidationErrorFor(command => command.UserAgent);
    }

    [Fact]
    public async Task UpsertWebPushSubscription_WithValidInput_HasNoErrors() {
        var validator = new UpsertWebPushSubscriptionCommandValidator();

        TestValidationResult<UpsertWebPushSubscriptionCommand> result = await validator.TestValidateAsync(
            new UpsertWebPushSubscriptionCommand(
                Guid.NewGuid(),
                "https://push.example/sub",
                PushTestKeys.PublicKey,
                PushTestKeys.Auth,
                ExpirationTimeUtc: null,
                "en",
                "Browser"));

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Theory]
    [InlineData("http://push.example/sub")]
    [InlineData("https://127.0.0.1/sub")]
    [InlineData("https://localhost/sub")]
    [InlineData("https://push.example:8443/sub")]
    [InlineData("https://user@push.example/sub")]
    [InlineData("https://push.example/sub#fragment")]
    public async Task UpsertWebPushSubscription_WithUnsafeEndpoint_HasError(string endpoint) {
        var validator = new UpsertWebPushSubscriptionCommandValidator();

        TestValidationResult<UpsertWebPushSubscriptionCommand> result = await validator.TestValidateAsync(
            new UpsertWebPushSubscriptionCommand(
                Guid.NewGuid(),
                endpoint,
                PushTestKeys.PublicKey,
                PushTestKeys.Auth,
                ExpirationTimeUtc: null,
                "en",
                "Browser"));

        result.ShouldHaveValidationErrorFor(command => command.Endpoint);
    }

    [Fact]
    public async Task UpsertWebPushSubscription_WithUnspecifiedExpiration_HasError() {
        var validator = new UpsertWebPushSubscriptionCommandValidator();

        TestValidationResult<UpsertWebPushSubscriptionCommand> result = await validator.TestValidateAsync(
            new UpsertWebPushSubscriptionCommand(
                Guid.NewGuid(),
                "https://push.example/sub",
                PushTestKeys.PublicKey,
                PushTestKeys.Auth,
                new DateTime(2026, 8, 19, 12, 0, 0, DateTimeKind.Unspecified),
                "en",
                "Browser"));

        result.ShouldHaveValidationErrorFor(command => command.ExpirationTimeUtc);
    }

    [Theory]
    [InlineData(DateTimeKind.Utc)]
    [InlineData(DateTimeKind.Local)]
    public async Task UpsertWebPushSubscription_WithSpecifiedExpiration_HasNoExpirationError(DateTimeKind kind) {
        var validator = new UpsertWebPushSubscriptionCommandValidator();

        TestValidationResult<UpsertWebPushSubscriptionCommand> result = await validator.TestValidateAsync(
            new UpsertWebPushSubscriptionCommand(
                Guid.NewGuid(),
                "https://push.example/sub",
                PushTestKeys.PublicKey,
                PushTestKeys.Auth,
                new DateTime(2026, 8, 19, 12, 0, 0, kind),
                "en",
                "Browser"));

        result.ShouldNotHaveValidationErrorFor(command => command.ExpirationTimeUtc);
    }

    [Fact]
    public async Task UpdateNotificationPreferences_RejectsInvalidLocalTimeAndIsoDay() {
        var validator = new UpdateNotificationPreferencesCommandValidator();
        var command = new UpdateNotificationPreferencesCommand(Guid.NewGuid(),
            PushNotificationsEnabled: null, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null,
            FastingCheckInReminderHours: null, FastingCheckInFollowUpReminderHours: null,
            MealReminderMinuteOfDay: -1, WeightReminderMinuteOfDay: 1440, WeightReminderIsoDayOfWeek: 0);

        TestValidationResult<UpdateNotificationPreferencesCommand> result = await validator.TestValidateAsync(command);
        result.ShouldHaveValidationErrorFor(item => item.MealReminderMinuteOfDay);
        result.ShouldHaveValidationErrorFor(item => item.WeightReminderMinuteOfDay);
        result.ShouldHaveValidationErrorFor(item => item.WeightReminderIsoDayOfWeek);

        TestValidationResult<UpdateNotificationPreferencesCommand> valid = await validator.TestValidateAsync(command with {
            MealReminderMinuteOfDay = 0,
            WeightReminderMinuteOfDay = 1439,
            WeightReminderIsoDayOfWeek = 7,
        });
        valid.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task UpdateNotificationPreferences_WithInvalidReminderHours_HasErrors() {
        var validator = new UpdateNotificationPreferencesCommandValidator();

        TestValidationResult<UpdateNotificationPreferencesCommand> result = await validator.TestValidateAsync(
            new UpdateNotificationPreferencesCommand(Guid.NewGuid(), PushNotificationsEnabled: null, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, 0, 169));

        result.ShouldHaveValidationErrorFor(command => command.FastingCheckInReminderHours);
        result.ShouldHaveValidationErrorFor(command => command.FastingCheckInFollowUpReminderHours);
    }

    [Fact]
    public async Task UpdateNotificationPreferences_WithFollowUpBeforeFirstReminder_HasError() {
        var validator = new UpdateNotificationPreferencesCommandValidator();

        TestValidationResult<UpdateNotificationPreferencesCommand> result = await validator.TestValidateAsync(
            new UpdateNotificationPreferencesCommand(Guid.NewGuid(), PushNotificationsEnabled: null, FastingPushNotificationsEnabled: null, SocialPushNotificationsEnabled: null, 12, 12));

        result.ShouldHaveValidationErrorFor(command => command);
    }

    [Fact]
    public async Task UpdateNotificationPreferences_WithValidInput_HasNoErrors() {
        var validator = new UpdateNotificationPreferencesCommandValidator();

        TestValidationResult<UpdateNotificationPreferencesCommand> result = await validator.TestValidateAsync(
            new UpdateNotificationPreferencesCommand(Guid.NewGuid(), PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true, SocialPushNotificationsEnabled: false, 12, 18));

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task ScheduleTestNotification_WithEmptyUserId_HasError() {
        var validator = new ScheduleTestNotificationCommandValidator();

        TestValidationResult<ScheduleTestNotificationCommand> result = await validator.TestValidateAsync(
            new ScheduleTestNotificationCommand(UserId: null, 15, "test"));

        result.ShouldHaveValidationErrorFor(command => command.UserId);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(3601)]
    public async Task ScheduleTestNotification_WithInvalidDelay_HasError(int delaySeconds) {
        var validator = new ScheduleTestNotificationCommandValidator();

        TestValidationResult<ScheduleTestNotificationCommand> result = await validator.TestValidateAsync(
            new ScheduleTestNotificationCommand(Guid.NewGuid(), delaySeconds, "test"));

        result.ShouldHaveValidationErrorFor(command => command.DelaySeconds);
    }

    [Fact]
    public async Task ScheduleTestNotification_WithValidInput_HasNoErrors() {
        var validator = new ScheduleTestNotificationCommandValidator();

        TestValidationResult<ScheduleTestNotificationCommand> result = await validator.TestValidateAsync(
            new ScheduleTestNotificationCommand(Guid.NewGuid(), 60, "test"));

        result.ShouldNotHaveAnyValidationErrors();
    }
}
