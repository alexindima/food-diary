using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Commands.RemoveWebPushSubscription;
using FoodDiary.Modules.Notifications.Application.Commands.ScheduleTestNotification;
using FoodDiary.Modules.Notifications.Application.Commands.ScheduleAdminTestNotification;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotificationPreferences;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotifications;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotificationOverview;
using FoodDiary.Modules.Notifications.Application.Queries.GetUnreadCount;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotificationReadStatus;
using FoodDiary.Modules.Notifications.Application.Queries.GetUnreadTaskNotifications;
using FoodDiary.Modules.Notifications.Application.Queries.GetWebPushConfiguration;
using FoodDiary.Modules.Notifications.Application.Queries.GetWebPushSubscriptions;
using FoodDiary.Modules.Notifications.Application.Commands.MarkNotificationRead;
using FoodDiary.Modules.Notifications.Application.Commands.MarkAllNotificationsRead;
using FoodDiary.Modules.Notifications.Application.Commands.UpdateNotificationPreferences;
using FoodDiary.Modules.Notifications.Application.Commands.UpsertWebPushSubscription;
using FoodDiary.Modules.Notifications.Presentation.Requests;
using FoodDiary.Modules.Notifications.Presentation.Contracts.Responses;
using FoodDiary.Modules.Notifications.Presentation.Responses;

namespace FoodDiary.Modules.Notifications.Presentation.Mappings;

public static class NotificationHttpMappings {
    extension(NotificationReadStatusHttpRequest request) {
        public GetNotificationReadStatusQuery ToQuery(Guid userId) => new(userId, request.NotificationIds);
    }

    extension(Guid id) {
        public GetNotificationsQuery ToNotificationsQuery() => new(id);
        public GetUnreadTaskNotificationsQuery ToUnreadTaskNotificationsQuery(Guid taskId) => new(id, taskId);
        public GetNotificationOverviewQuery ToNotificationOverviewQuery(string? cursor, int pageSize, bool unreadOnly, string? category) =>
            new(id, cursor, pageSize, unreadOnly, category);
        public GetUnreadCountQuery ToUnreadCountQuery(bool badgeOnly = false) => new(id, badgeOnly);
        public MarkNotificationReadCommand ToMarkReadCommand(Guid userId) => new(userId, id);
        public MarkAllNotificationsReadCommand ToMarkAllReadCommand(string? snapshot = null, string? category = null) =>
            new(id, snapshot, category);
        public GetNotificationPreferencesQuery ToNotificationPreferencesQuery() => new(id);
        public GetWebPushSubscriptionsQuery ToWebPushSubscriptionsQuery() => new(id);
    }

    extension(UpdateNotificationPreferencesHttpRequest request) {
        public UpdateNotificationPreferencesCommand ToCommand(Guid userId) =>
                new(
                    userId,
                    request.PushNotificationsEnabled,
                    request.FastingPushNotificationsEnabled,
                    request.SocialPushNotificationsEnabled,
                    request.FastingCheckInReminderHours,
                    request.FastingCheckInFollowUpReminderHours,
                    request.MealReminderEnabled,
                    request.MealReminderMinuteOfDay,
                    request.WeightReminderEnabled,
                    request.WeightReminderMinuteOfDay,
                    request.WeightReminderIsoDayOfWeek,
                    request.WeeklyAnalysisPushEnabled);
    }

    public static GetWebPushConfigurationQuery ToWebPushConfigurationQuery() => new();

    extension(UpsertWebPushSubscriptionHttpRequest request) {
        public UpsertWebPushSubscriptionCommand ToCommand(Guid userId) =>
                new(
                    userId,
                    request.Endpoint,
                    request.Keys.P256Dh,
                    request.Keys.Auth,
                    request.ExpirationTime,
                    request.Locale,
                    request.UserAgent,
                    request.ExpectedRevision);
    }

    extension(RemoveWebPushSubscriptionHttpRequest request) {
        public RemoveWebPushSubscriptionCommand ToCommand(Guid userId, string expectedRevision) =>
                new(userId, request.Endpoint, expectedRevision);
    }

    extension(ScheduleTestNotificationHttpRequest request) {
        public ScheduleAdminTestNotificationCommand ToAdminCommand(Guid actorUserId, Guid targetUserId) =>
            new(actorUserId, targetUserId, request.DelaySeconds, request.Type);

        public ScheduleTestNotificationCommand ToCommand(Guid userId) =>
                new(userId, request.DelaySeconds, request.Type);
    }

    extension(NotificationModel model) {
        public NotificationHttpResponse ToHttpResponse() =>
                new(model.Id, model.Type, model.Title, model.Body, model.TargetUrl, model.ReferenceId, model.IsRead,
                    model.CreatedAtUtc, NotificationCategories.Resolve(model.Type));
    }

    extension(NotificationOverviewModel model) {
        public NotificationOverviewHttpResponse ToHttpResponse() =>
            new([.. model.Items.Select(static item => item.ToHttpResponse())], model.UnreadCount) {
                UnreadByCategory = model.UnreadByCategory,
                NextCursor = model.NextCursor,
                Version = model.Version,
                Snapshot = model.Snapshot,
            };
    }

    extension(ScheduledNotificationModel model) {
        public ScheduledNotificationHttpResponse ToHttpResponse() =>
                new(model.Type, model.DelaySeconds, model.ScheduledAtUtc);
    }

    extension(WebPushConfigurationModel model) {
        public WebPushConfigurationHttpResponse ToHttpResponse() =>
                new(model.Enabled, model.PublicKey);
    }

    extension(NotificationPreferencesModel model) {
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

    extension(WebPushSubscriptionModel subscription) {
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
