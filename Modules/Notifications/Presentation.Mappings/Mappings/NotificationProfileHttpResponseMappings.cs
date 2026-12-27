using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Notifications.Presentation.Contracts.Responses;

namespace FoodDiary.Modules.Notifications.Presentation.Mappings.Mappings;

public static class NotificationProfileHttpResponseMappings {
    extension(UserNotificationPreferencesModel model) {
        public NotificationPreferencesHttpResponse ToHttpResponse() =>
                new(
                    model.PushNotificationsEnabled,
                    model.FastingPushNotificationsEnabled,
                    model.SocialPushNotificationsEnabled,
                    model.FastingCheckInReminderHours,
                    model.FastingCheckInFollowUpReminderHours,
                    model.MealReminderEnabled,
                    model.MealReminderMinuteOfDay,
                    model.WeightReminderEnabled,
                    model.WeightReminderMinuteOfDay,
                    model.WeightReminderIsoDayOfWeek,
                    model.WeeklyAnalysisPushEnabled);
    }

    extension(ProfileWebPushSubscriptionModel subscription) {
        public WebPushSubscriptionHttpResponse ToHttpResponse() =>
                new(
                    subscription.Endpoint,
                    subscription.EndpointHost,
                    subscription.ExpirationTimeUtc,
                    subscription.Locale,
                    subscription.UserAgent,
                    subscription.CreatedAtUtc,
                    subscription.UpdatedAtUtc,
                    subscription.Revision);
    }
}
