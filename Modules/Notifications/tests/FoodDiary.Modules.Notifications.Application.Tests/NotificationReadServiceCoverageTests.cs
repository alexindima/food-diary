using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class NotificationReadServiceCoverageTests {
    [Fact]
    public async Task ProfileNotificationReadService_GetWebPushSubscriptionsAsync_ExcludesExpiredAndRetainsUnknownExpiry() {
        var userId = UserId.New();
        var utcNow = new DateTime(2026, 7, 13, 8, 0, 0, DateTimeKind.Utc);
        IReadOnlyList<WebPushSubscriptionReadModel> readModels = [
            new(Endpoint: "https://push.example.com/expired", ExpirationTimeUtc: utcNow.AddTicks(-1), Locale: "en", UserAgent: "Chrome", CreatedAtUtc: utcNow, UpdatedAtUtc: null, Revision: "snapshot"),
            new(Endpoint: "https://push.example.com/unknown-expiry", ExpirationTimeUtc: null, Locale: "ru", UserAgent: "Firefox", CreatedAtUtc: utcNow, UpdatedAtUtc: null, Revision: "snapshot"),
            new(Endpoint: "https://push.example.com/expires-now", ExpirationTimeUtc: utcNow, Locale: "en", UserAgent: "Chrome", CreatedAtUtc: utcNow, UpdatedAtUtc: null, Revision: "snapshot"),
            new(Endpoint: "https://push.example.com/future", ExpirationTimeUtc: utcNow.AddDays(1), Locale: "en", UserAgent: "Safari", CreatedAtUtc: utcNow, UpdatedAtUtc: null, Revision: "snapshot"),
        ];
        IWebPushSubscriptionReadModelRepository repository = Substitute.For<IWebPushSubscriptionReadModelRepository>();
        repository.GetByUserReadModelsAsync(userId, Arg.Any<CancellationToken>()).Returns(readModels);
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(utcNow));
        var service = new ProfileNotificationReadService(repository, clock);

        IReadOnlyList<ProfileWebPushSubscriptionModel> result = await service.GetWebPushSubscriptionsAsync(userId, CancellationToken.None);

        Assert.Equal([readModels[1].Endpoint, readModels[3].Endpoint], result.Select(item => item.Endpoint), StringComparer.Ordinal);
        Assert.Null(result[0].ExpirationTimeUtc);
        Assert.Equal(readModels[3].ExpirationTimeUtc, result[1].ExpirationTimeUtc);
    }

    [Fact]
    public async Task ProfileNotificationReadService_GetWebPushSubscriptionsAsync_MapsEveryReadModel() {
        var userId = UserId.New();
        var createdAtUtc = new DateTime(2026, 7, 13, 8, 0, 0, DateTimeKind.Utc);
        IReadOnlyList<WebPushSubscriptionReadModel> readModels = [
            new(
                "https://push.example.com/subscriptions/one",
                createdAtUtc.AddDays(2),
                "ru",
                "Firefox",
                createdAtUtc,
                createdAtUtc.AddHours(1),
                "snapshot"),
        ];
        IWebPushSubscriptionReadModelRepository repository = Substitute.For<IWebPushSubscriptionReadModelRepository>();
        repository.GetByUserReadModelsAsync(userId, Arg.Any<CancellationToken>()).Returns(readModels);
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(createdAtUtc));
        var service = new ProfileNotificationReadService(repository, clock);

        IReadOnlyList<ProfileWebPushSubscriptionModel> result = await service.GetWebPushSubscriptionsAsync(userId, CancellationToken.None);

        ProfileWebPushSubscriptionModel subscription = Assert.Single(result);
        Assert.Equal("snapshot", subscription.Revision);
        Assert.Multiple(
            () => Assert.Equal("push.example.com", subscription.EndpointHost),
            () => Assert.Equal("ru", subscription.Locale),
            () => Assert.Equal("Firefox", subscription.UserAgent),
            () => Assert.Equal(createdAtUtc, subscription.CreatedAtUtc));
    }

    [Fact]
    public async Task WebPushDeliveryAudienceService_RemoveInvalidSubscriptionsAsync_WithEmptyIds_DoesNotReadOrDelete() {
        IWebPushSubscriptionReadRepository reader = Substitute.For<IWebPushSubscriptionReadRepository>();
        IWebPushSubscriptionCleanup writer = Substitute.For<IWebPushSubscriptionCleanup>();
        var service = new WebPushDeliveryAudienceService(
            reader,
            writer,
            Substitute.For<IUserNotificationProfileReadService>());

        await service.RemoveInvalidSubscriptionsAsync(UserId.New(), [], CancellationToken.None);

        await reader.DidNotReceive().GetByUserAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>());
        Assert.Empty(writer.ReceivedCalls());
    }

    [Fact]
    public async Task WebPushDeliveryAudienceService_GetActiveAudienceAsync_RemovesExpiredAndMapsActiveSubscription() {
        var user = User.Create("push-audience@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true, SocialPushNotificationsEnabled: true));
        var utcNow = new DateTime(2026, 7, 13, 9, 0, 0, DateTimeKind.Utc);
        var active = WebPushSubscription.Create(
            user.Id, "https://push.example.com/active", "p256", "auth", utcNow.AddHours(1), "en");
        var expired = WebPushSubscription.Create(
            user.Id, "https://push.example.com/expired", "old", "old-auth", utcNow, "ru");
        IWebPushSubscriptionReadRepository reader = Substitute.For<IWebPushSubscriptionReadRepository>();
        IWebPushSubscriptionCleanup writer = Substitute.For<IWebPushSubscriptionCleanup>();
        IUserNotificationProfileReadService users = CreateUserProfileService(user);
        reader.GetByUserAsync(user.Id, Arg.Any<CancellationToken>()).Returns([active, expired]);
        var service = new WebPushDeliveryAudienceService(reader, writer, users);

        IReadOnlyList<WebPushDeliverySubscription> result = await service.GetActiveAudienceAsync(
            user.Id,
            NotificationTypes.FastingCompleted,
            utcNow,
            CancellationToken.None);

        WebPushDeliverySubscription subscription = Assert.Single(result);
        Assert.Equal(active.Id.Value, subscription.Id);
        await writer.Received(1).DeleteExpiredAsync(user.Id, utcNow, CancellationToken.None);
    }

    [Fact]
    public async Task WebPushDeliveryAudienceService_GetActiveAudienceAsync_WithoutExpiredSubscriptions_DoesNotDelete() {
        var user = User.Create("push-active-only@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, SocialPushNotificationsEnabled: true));
        var utcNow = new DateTime(2026, 7, 25, 9, 0, 0, DateTimeKind.Utc);
        var active = WebPushSubscription.Create(
            user.Id, "https://push.example.com/active-only", "p256", "auth", utcNow.AddHours(1), "en");
        IWebPushSubscriptionReadRepository reader = Substitute.For<IWebPushSubscriptionReadRepository>();
        IWebPushSubscriptionCleanup writer = Substitute.For<IWebPushSubscriptionCleanup>();
        IUserNotificationProfileReadService users = CreateUserProfileService(user);
        reader.GetByUserAsync(user.Id, Arg.Any<CancellationToken>()).Returns([active]);
        var service = new WebPushDeliveryAudienceService(reader, writer, users);

        IReadOnlyList<WebPushDeliverySubscription> result = await service.GetActiveAudienceAsync(
            user.Id,
            NotificationTypes.NewComment,
            utcNow,
            CancellationToken.None);

        Assert.Single(result);
        Assert.Empty(writer.ReceivedCalls());
    }

    [Fact]
    public async Task WebPushDeliveryAudienceService_GetActiveAudienceAsync_WhenUserMissing_ReturnsEmptyWithoutReadingSubscriptions() {
        IWebPushSubscriptionReadRepository reader = Substitute.For<IWebPushSubscriptionReadRepository>();
        IUserNotificationProfileReadService users = Substitute.For<IUserNotificationProfileReadService>();
        users.GetAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<UserNotificationProfileModel>(AuthenticationErrors.InvalidToken)));
        var service = new WebPushDeliveryAudienceService(
            reader,
            Substitute.For<IWebPushSubscriptionCleanup>(),
            users);

        IReadOnlyList<WebPushDeliverySubscription> result = await service.GetActiveAudienceAsync(
            UserId.New(),
            NotificationTypes.NewComment,
            DateTime.UtcNow,
            CancellationToken.None);

        Assert.Empty(result);
        await reader.DidNotReceive().GetByUserAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task TestNotification_RespectsMasterPushSettingWithAllCategoriesDisabled(bool enabled) {
        var user = User.Create("test-push@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default,
            PushNotificationsEnabled: enabled, FastingPushNotificationsEnabled: false, SocialPushNotificationsEnabled: false));
        var subscription = WebPushSubscription.Create(user.Id, "https://push.example.com/test", "p256", "auth", locale: "ru");
        IWebPushSubscriptionReadRepository reader = Substitute.For<IWebPushSubscriptionReadRepository>();
        reader.GetByUserAsync(user.Id, Arg.Any<CancellationToken>()).Returns([subscription]);
        reader.HasActiveAsync(user.Id, Arg.Any<DateTime>(), Arg.Any<CancellationToken>()).Returns(_ => true);
        var service = new WebPushDeliveryAudienceService(reader, Substitute.For<IWebPushSubscriptionCleanup>(), CreateUserProfileService(user));
        DateTime now = DateTime.UtcNow;

        bool enqueue = await service.HasActiveAudienceAsync(user.Id, NotificationTypes.TestNotification, now, CancellationToken.None);
        IReadOnlyList<WebPushDeliverySubscription> audience = await service.GetActiveAudienceAsync(
            user.Id, NotificationTypes.TestNotification, now, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(enabled, enqueue),
            () => Assert.Equal(enabled ? 1 : 0, audience.Count));
    }

    [Fact]
    public async Task WebPushDeliveryAudienceService_GetActiveAudienceAsync_WhenCategoryDisabled_ReturnsEmpty() {
        var user = User.Create("push-disabled@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: false));
        IWebPushSubscriptionReadRepository reader = Substitute.For<IWebPushSubscriptionReadRepository>();
        IUserNotificationProfileReadService users = CreateUserProfileService(user);
        var service = new WebPushDeliveryAudienceService(
            reader,
            Substitute.For<IWebPushSubscriptionCleanup>(),
            users);

        IReadOnlyList<WebPushDeliverySubscription> result = await service.GetActiveAudienceAsync(
            user.Id,
            NotificationTypes.FastingWindowStarted,
            DateTime.UtcNow,
            CancellationToken.None);

        Assert.Empty(result);
        await reader.DidNotReceive().GetByUserAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task WebPushDeliveryAudienceService_RemoveInvalidSubscriptionsAsync_UsesSentVersionWithoutRereading() {
        var userId = UserId.New();
        var matching = new WebPushDeliverySubscription(Guid.NewGuid(), "https://push.example.com/matching", "p", "a", "en");
        IWebPushSubscriptionReadRepository reader = Substitute.For<IWebPushSubscriptionReadRepository>();
        IWebPushSubscriptionCleanup cleanup = Substitute.For<IWebPushSubscriptionCleanup>();
        var service = new WebPushDeliveryAudienceService(reader, cleanup, Substitute.For<IUserNotificationProfileReadService>());

        await service.RemoveInvalidSubscriptionsAsync(userId, [matching], CancellationToken.None);

        Assert.Empty(reader.ReceivedCalls());
        await cleanup.Received(1).DeleteInvalidAsync(userId, matching, CancellationToken.None);
    }

    [Theory]
    [InlineData(NotificationTypes.FastingCompleted)]
    [InlineData(NotificationTypes.EatingWindowStarted)]
    [InlineData(NotificationTypes.FastingWindowStarted)]
    [InlineData(NotificationTypes.FastingCheckInReminder)]
    [InlineData(NotificationTypes.DietologistInvitationReceived)]
    [InlineData(NotificationTypes.DietologistInvitationAccepted)]
    [InlineData(NotificationTypes.DietologistInvitationDeclined)]
    [InlineData(NotificationTypes.NewRecommendation)]
    [InlineData(NotificationTypes.NewRecommendationComment)]
    [InlineData(NotificationTypes.NewRecommendationCommentForDietologist)]
    [InlineData(NotificationTypes.NewClientTask)]
    [InlineData(NotificationTypes.ClientTaskChangedForDietologist)]
    [InlineData(NotificationTypes.ClientTaskCancelled)]
    [InlineData(NotificationTypes.ClientTaskDueSoon)]
    [InlineData(NotificationTypes.NewComment)]
    [InlineData("UnknownType")]
    public void WebPushDeliveryAudienceService_IsCategoryEnabled_CoversEveryNotificationCategory(string notificationType) {
        var user = User.Create("push-category@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true, SocialPushNotificationsEnabled: true));

        bool result = WebPushDeliveryAudienceService.IsCategoryEnabled(ToNotificationProfile(user), notificationType);

        Assert.True(result);
    }

    private static IUserNotificationProfileReadService CreateUserProfileService(User user) {
        IUserNotificationProfileReadService service = Substitute.For<IUserNotificationProfileReadService>();
        service.GetAsync(user.Id, Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Success(ToNotificationProfile(user))));
        return service;
    }

    private static UserNotificationProfileModel ToNotificationProfile(User user) =>
        new(
            user.Id,
            user.HasPassword,
            user.Language,
            user.PushNotificationsEnabled,
            user.FastingPushNotificationsEnabled,
            user.SocialPushNotificationsEnabled,
            user.FastingCheckInReminderHours,
            user.FastingCheckInFollowUpReminderHours);
}
