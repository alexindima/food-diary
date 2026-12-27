using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Services;

public sealed class WebPushDeliveryAudienceService(
    IWebPushSubscriptionReadRepository subscriptionReadRepository,
    IWebPushSubscriptionCleanup cleanup,
    IUserNotificationProfileReadService userProfileService) : IWebPushDeliveryAudienceService {
    public async Task<bool> HasActiveAudienceAsync(UserId userId, string notificationType, DateTime utcNow, CancellationToken cancellationToken) {
        IReadOnlyList<WebPushSubscription> subscriptions = await GetEligibleSubscriptionsAsync(userId, notificationType, cancellationToken);
        return subscriptions.Any(subscription => subscription.ExpirationTimeUtc is null || subscription.ExpirationTimeUtc > utcNow);
    }

    private async Task<IReadOnlyList<WebPushSubscription>> GetEligibleSubscriptionsAsync(
        UserId userId, string notificationType, CancellationToken cancellationToken) {
        Result<UserNotificationProfileModel> profileResult = await userProfileService.GetAsync(userId, cancellationToken);
        if (profileResult.IsFailure || !profileResult.Value.PushNotificationsEnabled || !IsCategoryEnabled(profileResult.Value, notificationType)) {
            return [];
        }

        return await subscriptionReadRepository.GetByUserAsync(userId, cancellationToken);
    }

    public async Task<IReadOnlyList<WebPushDeliverySubscription>> GetActiveAudienceAsync(
        UserId userId,
        string notificationType,
        DateTime utcNow,
        CancellationToken cancellationToken) {
        IReadOnlyList<WebPushSubscription> subscriptions = await GetEligibleSubscriptionsAsync(userId, notificationType, cancellationToken);
        if (subscriptions.Any(subscription => subscription.ExpirationTimeUtc <= utcNow)) {
            await cleanup.DeleteExpiredAsync(userId, utcNow, cancellationToken);
        }

        return [.. subscriptions
            .Where(subscription => subscription.ExpirationTimeUtc is null || subscription.ExpirationTimeUtc > utcNow)
            .Select(static subscription => new WebPushDeliverySubscription(
                subscription.Id.Value,
                subscription.Endpoint,
                subscription.P256Dh,
                subscription.Auth,
                subscription.Locale,
                subscription.ModifiedOnUtc,
                subscription.ExpirationTimeUtc))];
    }

    public async Task RemoveInvalidSubscriptionsAsync(
        UserId userId,
        IReadOnlyCollection<WebPushDeliverySubscription> subscriptions,
        CancellationToken cancellationToken) {
        foreach (WebPushDeliverySubscription subscription in subscriptions) {
            await cleanup.DeleteInvalidAsync(userId, subscription, cancellationToken);
        }
    }

    internal static bool IsCategoryEnabled(UserNotificationProfileModel user, string notificationType) {
        return notificationType switch {
            NotificationTypes.WeeklyNutritionAnalysisReady => user.WeeklyAnalysisPushEnabled,
            NotificationTypes.MealReminder => user.MealReminderEnabled,
            NotificationTypes.WeightReminder => user.WeightReminderEnabled,
            NotificationTypes.FastingCompleted => user.FastingPushNotificationsEnabled,
            NotificationTypes.EatingWindowStarted => user.FastingPushNotificationsEnabled,
            NotificationTypes.FastingWindowStarted => user.FastingPushNotificationsEnabled,
            NotificationTypes.FastingCheckInReminder => user.FastingPushNotificationsEnabled,
            NotificationTypes.DietologistInvitationReceived => user.SocialPushNotificationsEnabled,
            NotificationTypes.DietologistInvitationAccepted => user.SocialPushNotificationsEnabled,
            NotificationTypes.DietologistInvitationDeclined => user.SocialPushNotificationsEnabled,
            NotificationTypes.NewRecommendation => user.SocialPushNotificationsEnabled,
            NotificationTypes.NewRecommendationComment => user.SocialPushNotificationsEnabled,
            NotificationTypes.NewRecommendationCommentForDietologist => user.SocialPushNotificationsEnabled,
            NotificationTypes.NewClientTask => user.SocialPushNotificationsEnabled,
            NotificationTypes.ClientTaskChangedForDietologist => user.SocialPushNotificationsEnabled,
            NotificationTypes.ClientTaskCancelled => user.SocialPushNotificationsEnabled,
            NotificationTypes.ClientTaskDueSoon => user.SocialPushNotificationsEnabled,
            NotificationTypes.NewComment => user.SocialPushNotificationsEnabled,
            _ => true,
        };
    }
}
