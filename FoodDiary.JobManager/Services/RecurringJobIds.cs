namespace FoodDiary.JobManager.Services;

public static class RecurringJobIds {
    public const string ImageAssetsCleanup = "image-assets-cleanup";
    public const string NotificationsCleanup = "notifications-cleanup";
    public const string AtomicCommandReceiptsCleanup = "atomic-command-receipts-cleanup";
    public const string AdminMcpDraftsCleanup = "admin-mcp-drafts-cleanup";
    public const string UsersCleanup = "users-cleanup";
    public const string PendingBodyGoals = "users-pending-body-goals";
    public const string BillingRenewal = "billing-renewal";
    public const string BillingWebhookInbox = "billing-webhook-inbox";
    public const string BillingCancellationEmail = "billing-cancellation-email";
    public const string BillingCancellationTelegram = "billing-cancellation-telegram";
    public const string PaddleNotificationRecovery = "paddle-notification-recovery";
    public const string FastingNotifications = "fasting-notifications";
    public const string ImageObjectDeletionOutbox = "image-object-deletion-outbox";
    public const string EmailOutbox = "email-outbox";
    public const string NotificationWebPushOutbox = "notification-web-push-outbox";
    public const string AchievementEvaluationOutbox = "achievement-evaluation-outbox";
    public const string UserLoginEventsCleanup = "user-login-events-cleanup";
    public const string UserSessionsCleanup = "user-sessions-cleanup";
    public const string MarketingAttributionCleanup = "marketing-attribution-cleanup";
    public const string FastingTelemetryCleanup = "fasting-telemetry-cleanup";
    public const string ClientTaskReminders = "client-task-reminders";
    public const string PersonalReminders = "personal-reminders";
    public const string WeeklyGoalReminders = "weekly-goal-reminders";

    public const string WeeklyAnalysisScheduler = "weekly-analysis-scheduler";
    public const string WeeklyAnalysisProcessing = "weekly-analysis-processing";
    public const string WeeklyAnalysisNotification = "weekly-analysis-notification";

    public static readonly string[] All = [
        ImageAssetsCleanup,
        NotificationsCleanup,
        AtomicCommandReceiptsCleanup,
        AdminMcpDraftsCleanup,
        UsersCleanup,
        PendingBodyGoals,
        BillingRenewal,
        BillingWebhookInbox,
        BillingCancellationEmail,
        BillingCancellationTelegram,
        PaddleNotificationRecovery,
        FastingNotifications,
        ImageObjectDeletionOutbox,
        EmailOutbox,
        NotificationWebPushOutbox,
        AchievementEvaluationOutbox,
        UserLoginEventsCleanup,
        UserSessionsCleanup,
        MarketingAttributionCleanup,
        FastingTelemetryCleanup,
        ClientTaskReminders,
        WeeklyGoalReminders,
        PersonalReminders,
        WeeklyAnalysisScheduler,
        WeeklyAnalysisProcessing,
        WeeklyAnalysisNotification,
    ];
}
