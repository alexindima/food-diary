using System.Net;
using System.Reflection;
using System.Text.Json;
using MsOptions = Microsoft.Extensions.Options.Options;
using FoodDiary.Modules.Notifications.Infrastructure.Services;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using System.Globalization;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using Microsoft.Extensions.Logging.Abstractions;
using WebPush;
using WebPushOptions = FoodDiary.Modules.Notifications.Infrastructure.Options.WebPushOptions;

namespace FoodDiary.Modules.Notifications.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
public sealed class WebPushNotificationSenderTests {
    [Theory]
    [InlineData(true, "public", true)]
    [InlineData(true, "", false)]
    [InlineData(false, "public", false)]
    public void GetClientConfiguration_ReturnsEnabledOnlyWhenConfigured(bool enabled, string publicKey, bool expectedEnabled) {
        var subscriptionRepository = new RecordingSubscriptionRepository();
        WebPushNotificationSender sender = CreateSender(
            FixedTime,
            subscriptionRepository,
            new NullUserRepository(),
            new WebPushOptions {
                Enabled = enabled,
                Subject = "https://example.com",
                PublicKey = publicKey,
                PrivateKey = "private",
                DefaultUrl = "/",
            });

        WebPushClientConfiguration configuration = sender.GetClientConfiguration();

        Assert.Equal(expectedEnabled, configuration.Enabled);
        Assert.Equal(publicKey, configuration.PublicKey);
    }

    [Fact]
    public async Task SendAsync_WhenMasterPushDisabled_DoesNotLoadSubscriptions() {
        var user = User.Create("user@example.com", "hash");
        var subscriptionRepository = new RecordingSubscriptionRepository();
        WebPushNotificationSender sender = CreateSender(FixedTime, subscriptionRepository, new SingleUserRepository(user));
        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");

        await sender.SendAsync(notification, CancellationToken.None);

        Assert.Equal(0, subscriptionRepository.GetByUserCalls);
    }

    [Fact]
    public async Task SendAsync_WhenWebPushConfigurationDisabled_DoesNotLoadUser() {
        var user = User.Create("user@example.com", "hash");
        var userRepository = new RecordingUserRepository(user);
        var subscriptionRepository = new RecordingSubscriptionRepository();
        WebPushNotificationSender sender = CreateSender(
            FixedTime,
            subscriptionRepository,
            userRepository,
            new WebPushOptions {
                Enabled = false,
                Subject = "https://example.com",
                PublicKey = "public",
                PrivateKey = "private",
                DefaultUrl = "/",
            });
        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");

        await sender.SendAsync(notification, CancellationToken.None);

        Assert.Equal(0, userRepository.GetByIdCalls);
        Assert.Equal(0, subscriptionRepository.GetByUserCalls);
    }

    [Fact]
    public async Task SendAsync_WhenCategoryDisabled_DoesNotLoadSubscriptions() {
        var user = User.Create("user@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: false));
        var subscriptionRepository = new RecordingSubscriptionRepository();
        WebPushNotificationSender sender = CreateSender(FixedTime, subscriptionRepository, new SingleUserRepository(user));
        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");

        await sender.SendAsync(notification, CancellationToken.None);

        Assert.Equal(0, subscriptionRepository.GetByUserCalls);
    }

    [Fact]
    public async Task SendAsync_WhenCategoryEnabled_LoadsSubscriptions() {
        var user = User.Create("user@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, SocialPushNotificationsEnabled: true));
        var subscriptionRepository = new RecordingSubscriptionRepository();
        WebPushNotificationSender sender = CreateSender(FixedTime, subscriptionRepository, new SingleUserRepository(user));
        var notification = Notification.Create(user.Id, NotificationTypes.NewComment, "{}");

        await sender.SendAsync(notification, CancellationToken.None);

        Assert.Equal(1, subscriptionRepository.GetByUserCalls);
    }

    [Fact]
    public async Task SendBatchAsync_WhenAudienceExceedsLimit_ResumesWithRemainingSubscriptions() {
        var user = User.Create("bounded-push@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true));
        WebPushSubscription[] subscriptions = [.. Enumerable
            .Range(0, WebPushDeliveryLimits.MaximumSubscriptionsPerUser + 2)
            .Select(index => {
                string suffix = index.ToString(CultureInfo.InvariantCulture);
                return WebPushSubscription.Create(
                    user.Id,
                    $"https://push.example.com/subscriptions/{suffix}",
                    PushTestKeys.PublicKey,
                    PushTestKeys.Auth,
                    FixedNow.AddHours(1));
            })];
        var repository = new RecordingSubscriptionRepository(subscriptions);
        var webPushClient = new StubWebPushClientAdapter();
        var sender = new WebPushNotificationSender(
            CreateAudienceService(repository, new SingleUserRepository(user)),
            new StubNotificationTextRenderer(),
            MsOptions.Create(new WebPushOptions {
                Enabled = true,
                Subject = "https://example.com",
                PublicKey = "public",
                PrivateKey = "private",
                DefaultUrl = "/",
            }),
            webPushClient,
            FixedTime,
            NullLogger<WebPushNotificationSender>.Instance);

        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");
        WebPushDeliveryOutcome first = await sender.SendBatchAsync(notification, new HashSet<Guid>(), CancellationToken.None);
        Assert.True(first.RequiresRetry);
        Assert.Equal(WebPushDeliveryLimits.MaximumSubscriptionsPerUser, webPushClient.SendCalls);

        WebPushDeliveryOutcome next = await sender.SendBatchAsync(notification, first.CompletedSubscriptionIds.ToHashSet(), CancellationToken.None);
        Assert.False(next.RequiresRetry);
        Assert.Equal(subscriptions.Length, webPushClient.SendCalls);
        Assert.Equal(subscriptions.Length, first.CompletedSubscriptionIds.Union(next.CompletedSubscriptionIds).Count());
    }

    [Fact]
    public async Task SendAsync_WhenUserMissing_DoesNotLoadSubscriptions() {
        var userId = UserId.New();
        var subscriptionRepository = new RecordingSubscriptionRepository();
        WebPushNotificationSender sender = CreateSender(FixedTime, subscriptionRepository, new NullUserRepository());
        var notification = Notification.Create(userId, NotificationTypes.FastingCompleted, "{}");

        await sender.SendAsync(notification, CancellationToken.None);

        Assert.Equal(0, subscriptionRepository.GetByUserCalls);
    }

    [Fact]
    public async Task SendAsync_WhenCancellationIsRequested_PropagatesCancellation() {
        var user = User.Create("user@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true));
        var activeSubscription = WebPushSubscription.Create(
            user.Id,
            "https://push.example.com/subscriptions/active",
            PushTestKeys.PublicKey,
            PushTestKeys.Auth,
            FixedNow.AddMinutes(30),
            "en",
            "Chrome");
        var subscriptionRepository = new RecordingSubscriptionRepository([activeSubscription]);
        WebPushNotificationSender sender = CreateSender(FixedTime, subscriptionRepository, new SingleUserRepository(user));
        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");
        using var cancellationTokenSource = new CancellationTokenSource();
        await cancellationTokenSource.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            sender.SendAsync(notification, cancellationTokenSource.Token));

        Assert.Equal(1, subscriptionRepository.GetByUserCalls);
        Assert.Empty(subscriptionRepository.DeletedSubscriptions);
    }

    [Fact]
    public async Task SendAsync_WhenSubscriptionExpired_PrunesItBeforeSending() {
        var user = User.Create("user@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true));
        var expiredSubscription = WebPushSubscription.Create(
            user.Id,
            "https://push.example.com/subscriptions/expired",
            PushTestKeys.PublicKey,
            PushTestKeys.Auth,
            FixedNow.AddMinutes(-5),
            "en",
            "Chrome");
        var subscriptionRepository = new RecordingSubscriptionRepository([expiredSubscription]);
        WebPushNotificationSender sender = CreateSender(FixedTime, subscriptionRepository, new SingleUserRepository(user));
        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");

        await sender.SendAsync(notification, CancellationToken.None);

        Assert.Equal(1, subscriptionRepository.GetByUserCalls);
        Assert.Single(subscriptionRepository.DeletedSubscriptions);
        Assert.Equal(expiredSubscription.Endpoint, subscriptionRepository.DeletedSubscriptions[0].Endpoint);
    }

    [Fact]
    public void BuildPayload_UsesResolvedAbsoluteTargetUrl() {
        var user = User.Create("user@example.com", "hash");
        WebPushNotificationSender sender = CreateSender(
            FixedTime,
            new RecordingSubscriptionRepository(),
            new SingleUserRepository(user),
            new WebPushOptions {
                Enabled = true,
                Subject = "https://example.com",
                PublicKey = "public",
                PrivateKey = "private",
                DefaultUrl = "https://example.com/",
            });
        var notification = Notification.Create(
            user.Id,
            NotificationTypes.NewRecommendation,
            "{}",
            "11111111-1111-1111-1111-111111111111");

        string payload = InvokePrivate<string>(
            sender,
            "BuildPayload",
            notification,
            new NotificationText("Comment", "New comment"));

        Assert.Contains("Comment", payload, StringComparison.Ordinal);
        Assert.Contains("New comment", payload, StringComparison.Ordinal);
        Assert.Contains($"\"tag\":\"{notification.Id.Value:N}\"", payload, StringComparison.Ordinal);
        Assert.Contains("https://example.com", payload, StringComparison.Ordinal);
        Assert.Contains(NotificationTypes.NewRecommendation, payload, StringComparison.Ordinal);
        Assert.Contains("11111111-1111-1111-1111-111111111111", payload, StringComparison.Ordinal);
    }

    [Theory]
    [MemberData(nameof(ClickNavigationCases))]
    public void BuildPayload_DefinesWorkerClickNavigationForClosedAndOpenApps(
        string notificationType,
        string? referenceId,
        string defaultUrl,
        string expectedTargetUrl) {
        var user = User.Create("user@example.com", "hash");
        WebPushNotificationSender sender = CreateSender(
            FixedTime,
            new RecordingSubscriptionRepository(),
            new SingleUserRepository(user),
            new WebPushOptions {
                Enabled = true,
                Subject = "https://example.com",
                PublicKey = "public",
                PrivateKey = "private",
                DefaultUrl = defaultUrl,
            });
        var notification = Notification.Create(user.Id, notificationType, "{}", referenceId);

        string payload = InvokePrivate<string>(sender, "BuildPayload", notification, new NotificationText("Title", "Body"));

        using var document = JsonDocument.Parse(payload);
        JsonElement data = document.RootElement.GetProperty("notification").GetProperty("data");
        Assert.True(data.TryGetProperty("onActionClick", out JsonElement clickActions),
            "Web push must define a default click operation so a closed PWA can open.");
        JsonElement defaultAction = clickActions.GetProperty("default");
        string clickUrl = $"{expectedTargetUrl}{(expectedTargetUrl.Contains('?', StringComparison.Ordinal) ? "&" : "?")}notificationId={notification.Id.Value:D}&notificationUserId={user.Id.Value:D}";
        Assert.Multiple(
            () => Assert.Equal("navigateLastFocusedOrOpen", defaultAction.GetProperty("operation").GetString()),
            () => Assert.Equal(clickUrl, defaultAction.GetProperty("url").GetString()),
            () => Assert.Equal(clickUrl, data.GetProperty("targetUrl").GetString()),
            () => Assert.Equal(clickUrl, data.GetProperty("url").GetString()),
            () => Assert.Equal(notification.Id.Value.ToString("D"), data.GetProperty("notificationId").GetString()),
            () => Assert.Equal(user.Id.Value.ToString("D"), data.GetProperty("userId").GetString()),
            () => Assert.Equal("/assets/pwa/notification-icon-v20261029-192x192.png", document.RootElement.GetProperty("notification").GetProperty("icon").GetString()),
            () => Assert.Equal("/assets/pwa/notification-badge-v20261029-96x96.png", document.RootElement.GetProperty("notification").GetProperty("badge").GetString()),
            () => Assert.Equal(notificationType, data.GetProperty("type").GetString()),
            () => Assert.Equal(referenceId, data.GetProperty("referenceId").GetString()));
    }

    [Fact]
    public void ClickNavigationCases_CoverEveryPublishedNotificationType() {
        string[] notificationTypes = [.. typeof(NotificationTypes)
            .GetFields(BindingFlags.Public | BindingFlags.Static)
            .Where(field => field.IsLiteral && field.FieldType == typeof(string))
            .Select(field => (string)field.GetRawConstantValue()!)
            .Order(StringComparer.Ordinal)];
        string[] coveredTypes = [.. ClickNavigationCases
            .Select(testCase => (string)testCase[0])
            .Where(type => !string.Equals(type, "unknown", StringComparison.Ordinal))
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)];

        Assert.Equal(notificationTypes, coveredTypes);
    }

    public static TheoryData<string, string?, string, string> ClickNavigationCases => new() {
        { NotificationTypes.EatingWindowStarted, null, "/", "/fasting?intent=eating-window" },
        { NotificationTypes.FastingWindowStarted, null, "/", "/fasting?intent=fasting-window" },
        { NotificationTypes.FastingCompleted, null, "/", "/fasting?intent=session-complete" },
        { NotificationTypes.FastingCompleted, "fasting-completed:11111111-1111-1111-1111-111111111111:1", "/",
            "/fasting?intent=session-complete&sessionId=11111111-1111-1111-1111-111111111111" },
        { NotificationTypes.FastingCheckInReminder, null, "/", "/fasting" },
        { NotificationTypes.FastingCheckInReminder, "fasting-check-in-reminder:11111111-1111-1111-1111-111111111111:4", "/",
            "/fasting?intent=check-in&sessionId=11111111-1111-1111-1111-111111111111" },
        { NotificationTypes.NewRecommendation, "11111111-1111-1111-1111-111111111111", "https://example.com/", "https://example.com/recommendations?recommendationId=11111111-1111-1111-1111-111111111111" },
        { NotificationTypes.NewRecommendation, null, "/", "/recommendations" },
        { NotificationTypes.NewRecommendationComment, "11111111-1111-1111-1111-111111111111", "/", "/recommendations?recommendationId=11111111-1111-1111-1111-111111111111" },
        { NotificationTypes.NewRecommendationComment, null, "/", "/recommendations" },
        { NotificationTypes.NewRecommendationCommentForDietologist, "22222222-2222-2222-2222-222222222222|11111111-1111-1111-1111-111111111111", "/", "/dietologist/clients/22222222-2222-2222-2222-222222222222?recommendationId=11111111-1111-1111-1111-111111111111" },
        { NotificationTypes.NewRecommendationCommentForDietologist, "invalid-reference", "/profile", "/profile" },
        { NotificationTypes.NewClientTask, null, "/", "/recommendations" },
        { NotificationTypes.NewClientTask, "11111111-1111-1111-1111-111111111111", "/", "/recommendations?taskId=11111111-1111-1111-1111-111111111111" },
        { NotificationTypes.NewClientTask, "invalid", "/", "/recommendations" },
        { NotificationTypes.ClientTaskCancelled, null, "/", "/recommendations" },
        { NotificationTypes.ClientTaskCancelled, "11111111-1111-1111-1111-111111111111", "/", "/recommendations?taskId=11111111-1111-1111-1111-111111111111" },
        { NotificationTypes.ClientTaskDueSoon, null, "/", "/recommendations" },
        { NotificationTypes.ClientTaskDueSoon, "v1:11111111111111111111111111111111:22222222222222222222222222222222:500000:", "/", "/recommendations?taskId=11111111-1111-1111-1111-111111111111" },
        { NotificationTypes.ClientTaskDueSoon, "v1:11111111111111111111111111111111:broken:500000:", "/", "/recommendations" },
        { NotificationTypes.ClientTaskChangedForDietologist, "22222222-2222-2222-2222-222222222222", "/", "/dietologist/clients/22222222-2222-2222-2222-222222222222?section=tasks" },
        { NotificationTypes.ClientTaskChangedForDietologist, "22222222-2222-2222-2222-222222222222|11111111-1111-1111-1111-111111111111", "/",
            "/dietologist/clients/22222222-2222-2222-2222-222222222222?section=tasks&taskId=11111111-1111-1111-1111-111111111111" },
        { NotificationTypes.ClientTaskChangedForDietologist, null, "/profile", "/profile" },
        { NotificationTypes.PasswordSetupSuggested, null, "/", "/profile?intent=set-password" },
        { NotificationTypes.DietologistInvitationReceived, "33333333-3333-3333-3333-333333333333", "/", "/dietologist-invitations/33333333-3333-3333-3333-333333333333" },
        { NotificationTypes.DietologistInvitationReceived, null, "/profile", "/profile" },
        { NotificationTypes.DietologistInvitationAccepted, null, "/", "/profile?section=dietologist" },
        { NotificationTypes.DietologistInvitationDeclined, null, "/", "/profile?section=dietologist" },
        { NotificationTypes.TestNotification, "test-notification:TestNotification:11111111111111111111111111111111", "/", "/profile" },
        { NotificationTypes.MealReminder, "2026-12-25", "/", "/dashboard?intent=log-meal&date=2026-12-25" },
        { NotificationTypes.WeightReminder, "2026-12-21", "/", "/weight-history" },
        { NotificationTypes.WeeklyGoalReminder, null, "/", "/weekly-check-in" },
        { NotificationTypes.WeeklyNutritionAnalysisReady, "aac2f741-5383-49ac-be9d-e29fdb47caeb", "/",
            "/weekly-check-in?analysisId=aac2f741-5383-49ac-be9d-e29fdb47caeb" },
        { NotificationTypes.NewComment, null, "/", "/" },
        { NotificationTypes.NewComment, "11111111-1111-1111-1111-111111111111", "/", "/explore/11111111-1111-1111-1111-111111111111?section=comments" },
        { NotificationTypes.WeeklyCheckIn, null, "/", "/" },
        { NotificationTypes.Hydration, null, "/", "/" },
        { NotificationTypes.GoalReached, null, "/", "/" },
        { NotificationTypes.Lesson, null, "/", "/" },
        { NotificationTypes.MealPlan, null, "/", "/" },
        { NotificationTypes.Achievement, null, "/", "/" },
        { "unknown", null, "/profile", "/profile" },
        { "unknown", null, "https://example.com/profile", "https://example.com/profile" },
    };

    [Fact]
    public void ResolveUrl_WhenDefaultUrlIsRelative_ReturnsRelativePath() {
        var user = User.Create("user@example.com", "hash");
        WebPushNotificationSender sender = CreateSender(
            FixedTime,
            new RecordingSubscriptionRepository(),
            new SingleUserRepository(user),
            new WebPushOptions {
                Enabled = true,
                Subject = "https://example.com",
                PublicKey = "public",
                PrivateKey = "private",
                DefaultUrl = "/fallback",
            });
        var notification = Notification.Create(user.Id, "unknown", "{}");

        string url = InvokePrivate<string>(sender, "ResolveUrl", notification);

        Assert.Equal("/fallback", url);
    }

    [Theory]
    [InlineData(HttpStatusCode.Gone, true)]
    [InlineData(HttpStatusCode.NotFound, true)]
    [InlineData(HttpStatusCode.BadRequest, false)]
    public void IsExpiredSubscription_ReturnsTrueOnlyForGoneOrNotFound(HttpStatusCode statusCode, bool expected) {
        var exception = new WebPushException(
            "failed",
            new PushSubscription("https://push.example.com/subscriptions/1", PushTestKeys.PublicKey, "auth"),
            new HttpResponseMessage(statusCode));

        bool result = InvokePrivateStatic<bool>("IsExpiredSubscription", exception);

        Assert.Equal(expected, result);
    }

    [Theory]
    [InlineData(NotificationTypes.EatingWindowStarted, true, false, true)]
    [InlineData(NotificationTypes.FastingWindowStarted, true, false, true)]
    [InlineData(NotificationTypes.FastingCheckInReminder, true, false, true)]
    [InlineData(NotificationTypes.DietologistInvitationReceived, false, true, true)]
    [InlineData(NotificationTypes.DietologistInvitationAccepted, false, true, true)]
    [InlineData(NotificationTypes.DietologistInvitationDeclined, false, true, true)]
    [InlineData(NotificationTypes.NewRecommendation, false, true, true)]
    [InlineData(NotificationTypes.NewComment, false, true, true)]
    [InlineData("unknown", false, false, true)]
    [InlineData(NotificationTypes.EatingWindowStarted, false, false, false)]
    [InlineData(NotificationTypes.DietologistInvitationReceived, false, false, false)]
    public void IsCategoryEnabled_MapsNotificationTypesToUserPreferences(
        string notificationType,
        bool fastingEnabled,
        bool socialEnabled,
        bool expected) {
        var user = User.Create("user@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: fastingEnabled, SocialPushNotificationsEnabled: socialEnabled));

        bool result = InvokeAudiencePrivateStatic<bool>("IsCategoryEnabled", ToNotificationProfile(user), notificationType);

        Assert.Equal(expected, result);
    }

    private static WebPushNotificationSender CreateSender(
        TimeProvider timeProvider,
        RecordingSubscriptionRepository subscriptionRepository,
        IUserRepository userRepository,
        WebPushOptions? options = null,
        IWebPushClientAdapter? webPushClient = null,
        TimeSpan? deliveryDeadline = null) {
        return new WebPushNotificationSender(
            CreateAudienceService(subscriptionRepository, userRepository),
            new StubNotificationTextRenderer(),
            MsOptions.Create(options ?? new WebPushOptions {
                Enabled = true,
                Subject = "https://example.com",
                PublicKey = "public",
                PrivateKey = "private",
                DefaultUrl = "/",
            }),
            webPushClient ?? new StubWebPushClientAdapter(),
            timeProvider,
            NullLogger<WebPushNotificationSender>.Instance) {
            DeliveryDeadline = deliveryDeadline ?? TimeSpan.FromSeconds(35),
        };
    }

    [Fact]
    public async Task HasActiveAudienceAsync_DoesNotCleanExpiredSubscriptionsWhileEnqueuing() {
        var user = User.Create("author@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true));
        var expired = WebPushSubscription.Create(user.Id, "https://push.example.com/expired", "key", PushTestKeys.Auth, FixedNow);
        var repository = new RecordingSubscriptionRepository([expired]);
        WebPushDeliveryAudienceService service = CreateAudienceService(repository, new SingleUserRepository(user));

        Assert.False(await service.HasActiveAudienceAsync(user.Id, "test", FixedNow, CancellationToken.None));
        Assert.Empty(repository.DeletedSubscriptions);
        Assert.Empty(await service.GetActiveAudienceAsync(user.Id, "test", FixedNow, CancellationToken.None));
        Assert.Same(expired, Assert.Single(repository.DeletedSubscriptions));
    }

    [Fact]
    public async Task SendAsync_WhenPushClientReportsExpiredSubscription_DeletesInvalidSubscriptions() {
        var user = User.Create("expired@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true));
        var activeSubscription = WebPushSubscription.Create(
            user.Id,
            "https://push.example.com/subscriptions/expired",
            PushTestKeys.PublicKey,
            PushTestKeys.Auth,
            FixedNow.AddMinutes(30),
            "en",
            "Chrome");
        var subscriptionRepository = new RecordingSubscriptionRepository([activeSubscription]);
        var webPushClient = new StubWebPushClientAdapter(new WebPushException(
            "gone",
            new PushSubscription(activeSubscription.Endpoint, activeSubscription.P256Dh, activeSubscription.Auth),
            new HttpResponseMessage(HttpStatusCode.Gone)));
        var sender = new WebPushNotificationSender(
            CreateAudienceService(subscriptionRepository, new SingleUserRepository(user)),
            new StubNotificationTextRenderer(),
            MsOptions.Create(new WebPushOptions {
                Enabled = true,
                Subject = "https://example.com",
                PublicKey = "public",
                PrivateKey = "private",
                DefaultUrl = "/",
            }),
            webPushClient,
            FixedTime,
            NullLogger<WebPushNotificationSender>.Instance);
        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");

        await sender.SendAsync(notification, CancellationToken.None);

        Assert.Equal(1, webPushClient.SendCalls);
        WebPushSubscription deleted = Assert.Single(subscriptionRepository.DeletedSubscriptions);
        Assert.Equal(activeSubscription.Id, deleted.Id);
    }

    [Fact]
    public async Task SendBatchAsync_WhenInvalidDeviceCleanupTimesOut_AcknowledgesProviderRejection() {
        var user = User.Create("stale@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true));
        var subscription = WebPushSubscription.Create(user.Id, "https://push.example.com/stale", PushTestKeys.PublicKey, PushTestKeys.Auth);
        var repository = new RecordingSubscriptionRepository([subscription]) { FailCleanup = true };
        var rejected = new WebPushException("gone", new PushSubscription(subscription.Endpoint, subscription.P256Dh, subscription.Auth),
            new HttpResponseMessage(HttpStatusCode.Gone));
        WebPushNotificationSender sender = CreateSender(FixedTime, repository, new SingleUserRepository(user),
            webPushClient: new StubWebPushClientAdapter(rejected));
        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");

        WebPushDeliveryOutcome outcome = await sender.SendBatchAsync(notification, new HashSet<Guid>(), CancellationToken.None);

        Assert.False(outcome.RequiresRetry);
        Assert.Equal(subscription.Id.Value, Assert.Single(outcome.CompletedSubscriptionIds));
        Assert.Empty(repository.DeletedSubscriptions);
    }

    [Fact]
    public async Task SendAsync_WhenPushClientSucceeds_DoesNotDeleteSubscriptions() {
        var user = User.Create("delivered@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true));
        var activeSubscription = WebPushSubscription.Create(
            user.Id,
            "https://push.example.com/subscriptions/active",
            PushTestKeys.PublicKey,
            PushTestKeys.Auth,
            FixedNow.AddMinutes(30),
            "en",
            "Chrome");
        var subscriptionRepository = new RecordingSubscriptionRepository([activeSubscription]);
        var webPushClient = new StubWebPushClientAdapter();
        var sender = new WebPushNotificationSender(
            CreateAudienceService(subscriptionRepository, new SingleUserRepository(user)),
            new StubNotificationTextRenderer(),
            MsOptions.Create(new WebPushOptions {
                Enabled = true,
                Subject = "https://example.com",
                PublicKey = "public",
                PrivateKey = "private",
                DefaultUrl = "/",
            }),
            webPushClient,
            FixedTime,
            NullLogger<WebPushNotificationSender>.Instance);
        var notification = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");

        await sender.SendAsync(notification, CancellationToken.None);

        Assert.Equal(1, webPushClient.SendCalls);
        Assert.Empty(subscriptionRepository.DeletedSubscriptions);
    }

    [Fact]
    public async Task SendAsync_WhenPushClientFailsUnexpectedly_RequiresRetryWithoutDeletingSubscription() {
        var user = User.Create("failed-push@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true));
        WebPushSubscription subscription = CreateActiveSubscription(user, "failed");
        var repository = new RecordingSubscriptionRepository([subscription]);
        var webPushClient = new StubWebPushClientAdapter(new InvalidOperationException("transport failed"));
        WebPushNotificationSender sender = CreateSender(
            FixedTime,
            repository,
            new SingleUserRepository(user),
            webPushClient: webPushClient);

        await Assert.ThrowsAsync<HttpRequestException>(() => sender.SendAsync(
            Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}"),
            CancellationToken.None));

        Assert.Equal(1, webPushClient.SendCalls);
        Assert.Empty(repository.DeletedSubscriptions);
    }

    [Fact]
    public async Task SendAsync_WhenCallerCancelsDuringDelivery_PropagatesCancellation() {
        var user = User.Create("canceled-push@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true));
        WebPushSubscription subscription = CreateActiveSubscription(user, "cancel");
        var repository = new RecordingSubscriptionRepository([subscription]);
        var webPushClient = new BlockingWebPushClientAdapter();
        WebPushNotificationSender sender = CreateSender(
            FixedTime,
            repository,
            new SingleUserRepository(user),
            webPushClient: webPushClient);
        using var cancellationTokenSource = new CancellationTokenSource();

        Task sendTask = sender.SendAsync(
            Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}"),
            cancellationTokenSource.Token);
        await webPushClient.Started.Task.WaitAsync(TimeSpan.FromSeconds(2), TimeProvider.System, cancellationTokenSource.Token);
        await cancellationTokenSource.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => sendTask);
        Assert.Empty(repository.DeletedSubscriptions);
    }

    [Fact]
    public async Task SendAsync_WhenDeliveryDeadlineExpires_RequiresRetryWithoutDeletingSubscription() {
        var user = User.Create("deadline-push@example.com", "hash");
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, FastingPushNotificationsEnabled: true));
        WebPushSubscription subscription = CreateActiveSubscription(user, "deadline");
        var repository = new RecordingSubscriptionRepository([subscription]);
        var webPushClient = new BlockingWebPushClientAdapter();
        TimeProvider timeProvider = Substitute.For<TimeProvider>();
        timeProvider.GetUtcNow().Returns(new DateTimeOffset(FixedNow));
        Action? expireDeadline = null;
        timeProvider.CreateTimer(
            Arg.Any<TimerCallback>(), Arg.Any<object?>(), Arg.Any<TimeSpan>(), Arg.Any<TimeSpan>())
            .Returns(call => {
                TimerCallback callback = call.ArgAt<TimerCallback>(0);
                object? state = call.ArgAt<object?>(1);
                expireDeadline = () => callback(state);
                return Substitute.For<ITimer>();
            });
        WebPushNotificationSender sender = CreateSender(
            timeProvider,
            repository,
            new SingleUserRepository(user),
            webPushClient: webPushClient);

        Task sendTask = sender.SendAsync(
            Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}"),
            CancellationToken.None);

        await webPushClient.Started.Task.WaitAsync(TimeSpan.FromSeconds(10), TimeProvider.System);
        Assert.False(sendTask.IsCompleted);
        Assert.NotNull(expireDeadline);
        expireDeadline();
        await Assert.ThrowsAsync<HttpRequestException>(() => sendTask.WaitAsync(TimeSpan.FromSeconds(10), TimeProvider.System));

        timeProvider.Received(1).CreateTimer(
            Arg.Any<TimerCallback>(), Arg.Any<object?>(), TimeSpan.FromSeconds(35), Timeout.InfiniteTimeSpan);
        Assert.Empty(repository.DeletedSubscriptions);
    }

    private static WebPushSubscription CreateActiveSubscription(User user, string suffix) =>
        WebPushSubscription.Create(
            user.Id,
            $"https://push.example.com/subscriptions/{suffix}",
            PushTestKeys.PublicKey,
            PushTestKeys.Auth,
            FixedNow.AddMinutes(30),
            "en",
            "Chrome");

    private static T InvokePrivate<T>(object instance, string methodName, params object[] args) {
        MethodInfo method = instance.GetType().GetMethod(
            methodName,
            BindingFlags.Instance | BindingFlags.NonPublic)!;
        return (T)method.Invoke(instance, args)!;
    }

    private static readonly DateTime FixedNow = new(2026, 7, 1, 8, 0, 0, DateTimeKind.Utc);
    private static readonly TimeProvider FixedTime = new FixedTimeProvider();

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(FixedNow);
    }

    private static T InvokePrivateStatic<T>(string methodName, params object[] args) {
        MethodInfo method = typeof(WebPushNotificationSender).GetMethod(
            methodName,
            BindingFlags.Static | BindingFlags.NonPublic)!;
        return (T)method.Invoke(null, args)!;
    }

    private static T InvokeAudiencePrivateStatic<T>(string methodName, params object[] args) {
        MethodInfo method = typeof(WebPushDeliveryAudienceService).GetMethod(
            methodName,
            BindingFlags.Static | BindingFlags.NonPublic)!;
        return (T)method.Invoke(null, args)!;
    }

    private static WebPushDeliveryAudienceService CreateAudienceService(
        RecordingSubscriptionRepository subscriptionRepository,
        IUserRepository userRepository) =>
        new(subscriptionRepository, subscriptionRepository, new UserNotificationProfileAdapter(userRepository));

    [ExcludeFromCodeCoverage]
    private sealed class UserNotificationProfileAdapter(IUserRepository repository) : IUserNotificationProfileReadService {
        public async Task<Result<UserNotificationProfileModel>> GetAsync(
            UserId userId,
            CancellationToken cancellationToken = default) {
            User? user = await repository.GetByIdAsync(userId, cancellationToken);
            if (user is null) {
                return Result.Failure<UserNotificationProfileModel>(AuthenticationErrors.InvalidToken);
            }

            return Result.Success(ToNotificationProfile(user));
        }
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

    [ExcludeFromCodeCoverage]
    private sealed class RecordingSubscriptionRepository(IEnumerable<WebPushSubscription>? subscriptions = null) : IWebPushSubscriptionRepository, IWebPushSubscriptionCleanup {
        public Task DeleteExpiredAsync(UserId userId, DateTime utcNow, CancellationToken cancellationToken) {
            DeletedSubscriptions.AddRange((subscriptions ?? []).Where(x => x.UserId == userId && x.ExpirationTimeUtc <= utcNow));
            return Task.CompletedTask;
        }

        public bool FailCleanup { get; init; }

        public Task DeleteInvalidAsync(UserId userId, WebPushDeliverySubscription subscription, CancellationToken cancellationToken) {
            if (FailCleanup) {
                throw new TimeoutException();
            }
            DeletedSubscriptions.AddRange((subscriptions ?? []).Where(x => x.UserId == userId && x.Id.Value == subscription.Id));
            return Task.CompletedTask;
        }

        public int GetByUserCalls { get; private set; }
        public List<WebPushSubscription> DeletedSubscriptions { get; } = [];

        public Task<WebPushSubscription?> GetByEndpointAsync(string endpoint, bool asTracking = false, CancellationToken cancellationToken = default) =>
            Task.FromResult<WebPushSubscription?>(null);

        public Task<bool> HasActiveAsync(UserId userId, DateTime utcNow, CancellationToken cancellationToken) =>
            Task.FromResult((subscriptions ?? []).Any(s => s.UserId == userId && (s.ExpirationTimeUtc is null || s.ExpirationTimeUtc > utcNow)));

        public Task<IReadOnlyList<WebPushSubscription>> GetByUserAsync(UserId userId, CancellationToken cancellationToken = default) {
            GetByUserCalls++;
            return Task.FromResult<IReadOnlyList<WebPushSubscription>>(subscriptions?.ToList() ?? []);
        }

        public Task<IReadOnlyList<WebPushSubscriptionReadModel>> GetByUserReadModelsAsync(UserId userId, CancellationToken cancellationToken = default) {
            IReadOnlyList<WebPushSubscriptionReadModel> items = [.. (subscriptions?.ToList() ?? [])
                .Where(subscription => subscription.UserId == userId)
                .Select(subscription => new WebPushSubscriptionReadModel(
                    subscription.Endpoint,
                    subscription.ExpirationTimeUtc,
                    subscription.Locale,
                    subscription.UserAgent,
                    subscription.CreatedOnUtc,
                    subscription.ModifiedOnUtc,
                    subscription.GetRevision()))];
            return Task.FromResult(items);
        }

        public Task<WebPushSubscription> AddAsync(WebPushSubscription subscription, CancellationToken cancellationToken = default) =>
            Task.FromResult(subscription);

        public Task UpdateAsync(WebPushSubscription subscription, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task DeleteAsync(WebPushSubscription subscription, CancellationToken cancellationToken = default) =>
            Task.CompletedTask;

        public Task DeleteRangeAsync(IReadOnlyCollection<WebPushSubscription> subscriptions, CancellationToken cancellationToken = default) {
            DeletedSubscriptions.AddRange(subscriptions);
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class SingleUserRepository(User user) : IUserRepository {
        public Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByEmailIncludingDeletedAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByIdAsync(UserId id, CancellationToken cancellationToken = default) => Task.FromResult<User?>(user.Id == id ? user : null);
        public Task<User?> GetByIdIncludingDeletedAsync(UserId id, CancellationToken cancellationToken = default) => Task.FromResult<User?>(user.Id == id ? user : null);
        public Task<User?> GetByTelegramUserIdAsync(long telegramUserId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByTelegramUserIdIncludingDeletedAsync(long telegramUserId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(string? search, int page, int limit, bool includeDeleted, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<User> RecentUsers)> GetAdminDashboardSummaryAsync(int recentLimit, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyList<Role>> GetRolesByNamesAsync(IReadOnlyList<string> names, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User> AddAsync(User userToAdd, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task UpdateAsync(User userToUpdate, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingUserRepository(User? user) : IUserRepository {
        public int GetByIdCalls { get; private set; }

        public Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByEmailIncludingDeletedAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<User?> GetByIdAsync(UserId id, CancellationToken cancellationToken = default) {
            GetByIdCalls++;
            return Task.FromResult(user?.Id == id ? user : null);
        }

        public Task<User?> GetByIdIncludingDeletedAsync(UserId id, CancellationToken cancellationToken = default) => Task.FromResult<User?>(user?.Id == id ? user : null);
        public Task<User?> GetByTelegramUserIdAsync(long telegramUserId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByTelegramUserIdIncludingDeletedAsync(long telegramUserId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(string? search, int page, int limit, bool includeDeleted, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<User> RecentUsers)> GetAdminDashboardSummaryAsync(int recentLimit, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyList<Role>> GetRolesByNamesAsync(IReadOnlyList<string> names, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User> AddAsync(User userToAdd, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task UpdateAsync(User userToUpdate, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class NullUserRepository : IUserRepository {
        public Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByEmailIncludingDeletedAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByIdAsync(UserId id, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
        public Task<User?> GetByIdIncludingDeletedAsync(UserId id, CancellationToken cancellationToken = default) => Task.FromResult<User?>(null);
        public Task<User?> GetByTelegramUserIdAsync(long telegramUserId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByTelegramUserIdIncludingDeletedAsync(long telegramUserId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(string? search, int page, int limit, bool includeDeleted, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<User> RecentUsers)> GetAdminDashboardSummaryAsync(int recentLimit, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyList<Role>> GetRolesByNamesAsync(IReadOnlyList<string> names, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User> AddAsync(User userToAdd, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task UpdateAsync(User userToUpdate, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubNotificationTextRenderer : INotificationTextRenderer {
        public NotificationText Render(string type, string? locale = null, params object[] arguments) =>
            new("Title", "Body");

        public NotificationText RenderFromPayload(string type, string payloadJson, string? locale = null) =>
            new("Title", "Body");
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubWebPushClientAdapter(Exception? exception = null) : IWebPushClientAdapter {
        private int _sendCalls;

        public int SendCalls => Volatile.Read(ref _sendCalls);

        public Task SendNotificationAsync(
            PushSubscription subscription,
            string payload,
            VapidDetails vapidDetails,
            CancellationToken cancellationToken) {
            Interlocked.Increment(ref _sendCalls);
            return exception is null
                ? Task.CompletedTask
                : Task.FromException(exception);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class BlockingWebPushClientAdapter : IWebPushClientAdapter {
        public TaskCompletionSource Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public async Task SendNotificationAsync(
            PushSubscription subscription,
            string payload,
            VapidDetails vapidDetails,
            CancellationToken cancellationToken) {
            Started.TrySetResult();
            await Task.Delay(Timeout.InfiniteTimeSpan, FixedTime, cancellationToken);
        }
    }
}
