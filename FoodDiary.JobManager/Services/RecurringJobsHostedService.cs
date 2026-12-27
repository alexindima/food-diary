using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using Hangfire;
using Hangfire.Common;
using Hangfire.Storage;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Services;

public sealed class RecurringJobsHostedService(
    IRecurringJobManager recurringJobManager,
    IRecurringJobRegistrationVerifier recurringJobRegistrationVerifier,
    IOptions<ImageCleanupOptions> options,
    IOptions<BillingRenewalOptions> billingRenewalOptions,
    IOptions<FastingNotificationOptions> fastingNotificationOptions,
    IOptions<ImageObjectDeletionOutboxOptions> imageObjectDeletionOutboxOptions,
    IOptions<EmailOutboxOptions> emailOutboxOptions,
    IOptions<NotificationWebPushOutboxOptions> notificationWebPushOutboxOptions,
    IOptions<NotificationCleanupOptions> notificationCleanupOptions,
    IOptions<UserLoginEventCleanupOptions> userLoginEventCleanupOptions,
    IOptions<MarketingAttributionCleanupOptions> marketingAttributionCleanupOptions,
    IOptions<UserCleanupOptions> userCleanupOptions,
    IOptions<ClientTaskReminderOptions> clientTaskReminderOptions,
    IOptions<WeeklyGoalReminderOptions> weeklyGoalReminderOptions,
    ILogger<RecurringJobsHostedService> logger,
    JobManagerHealth health,
    IOptions<AchievementEvaluationOutboxOptions>? achievementEvaluationOutboxOptions = null,
    IOptions<FastingTelemetryCleanupOptions>? fastingTelemetryCleanupOptions = null,
    IOptions<UserSessionCleanupOptions>? userSessionCleanupOptions = null,
    WeeklyAnalysisOptions? analysis = null) : IHostedService {
    public async Task StartAsync(CancellationToken cancellationToken) {
        int retryCount = 0;

        while (true) {
            cancellationToken.ThrowIfCancellationRequested();

            try {
                RegisterJobs();

                if (retryCount > 0) {
                    logger.LogInformation(
                        "Recurring job registration recovered after {RetryCount} distributed lock retries.",
                        retryCount);
                }

                return;
            } catch (DistributedLockTimeoutException) {
                cancellationToken.ThrowIfCancellationRequested();
                retryCount++;

                int delaySeconds = Math.Min(30, 1 << Math.Min(5, retryCount - 1));
                if (retryCount == 1 || retryCount % 10 == 0) {
                    logger.LogWarning(
                        "Recurring job registration lock unavailable after {RetryCount} attempts. Retrying in {DelaySeconds} seconds.",
                        retryCount,
                        delaySeconds);
                }

                await Task.Delay(TimeSpan.FromSeconds(delaySeconds), cancellationToken);
            }
        }
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    private void RegisterJobs() {
        ImageCleanupOptions settings = options.Value;
        BillingRenewalOptions billingRenewalSettings = billingRenewalOptions.Value;
        FastingNotificationOptions fastingNotificationSettings = fastingNotificationOptions.Value;
        ImageObjectDeletionOutboxOptions imageOutboxSettings = imageObjectDeletionOutboxOptions.Value;
        EmailOutboxOptions emailOutboxSettings = emailOutboxOptions.Value;
        NotificationWebPushOutboxOptions notificationOutboxSettings = notificationWebPushOutboxOptions.Value;
        AchievementEvaluationOutboxOptions achievementOutboxSettings = achievementEvaluationOutboxOptions?.Value ?? new();
        Register(
            ImageCleanupJob.JobName,
            RecurringJobIds.ImageAssetsCleanup,
            Job.FromExpression<ImageCleanupJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(settings.Cron, "0 * * * *"));
        Register(
            BillingRenewalJob.JobName,
            RecurringJobIds.BillingRenewal,
            Job.FromExpression<BillingRenewalJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(billingRenewalSettings.Cron, "15 * * * *"),
            billingRenewalSettings.Enabled);
        RegisterBillingJobs();
        Register(
            FastingNotificationJob.JobName,
            RecurringJobIds.FastingNotifications,
            Job.FromExpression<FastingNotificationJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(fastingNotificationSettings.Cron, "* * * * *"),
            fastingNotificationSettings.Enabled);
        Register(
            ImageObjectDeletionOutboxJob.JobName,
            RecurringJobIds.ImageObjectDeletionOutbox,
            Job.FromExpression<ImageObjectDeletionOutboxJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(imageOutboxSettings.Cron, "* * * * *"),
            imageOutboxSettings.Enabled);
        Register(
            EmailOutboxJob.JobName,
            RecurringJobIds.EmailOutbox,
            Job.FromExpression<EmailOutboxJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(emailOutboxSettings.Cron, "* * * * *"),
            emailOutboxSettings.Enabled);
        Register(
            NotificationWebPushOutboxJob.JobName,
            RecurringJobIds.NotificationWebPushOutbox,
            Job.FromExpression<NotificationWebPushOutboxJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(notificationOutboxSettings.Cron, "* * * * *"),
            notificationOutboxSettings.Enabled);
        RegisterAchievementOutboxJob(achievementOutboxSettings);
        RegisterRetentionJobs();
        RegisterReminderJobs();
        RegisterAnalysisJobs();
        recurringJobRegistrationVerifier.EnsureRegistered(RecurringJobIds.All);
        health.RecordRegistration();
    }

    private void RegisterRetentionJobs() {
        NotificationCleanupOptions notificationSettings = notificationCleanupOptions.Value;
        UserLoginEventCleanupOptions userLoginEventSettings = userLoginEventCleanupOptions.Value;
        MarketingAttributionCleanupOptions marketingAttributionSettings = marketingAttributionCleanupOptions.Value;
        FastingTelemetryCleanupOptions fastingTelemetrySettings = fastingTelemetryCleanupOptions?.Value ?? new();
        UserCleanupOptions userSettings = userCleanupOptions.Value;
        Register(
            AtomicCommandReceiptCleanupJob.JobName,
            RecurringJobIds.AtomicCommandReceiptsCleanup,
            Job.FromExpression<AtomicCommandReceiptCleanupJob>(job => job.Execute(CancellationToken.None)),
            "*/15 * * * *");
        RegisterAdminMcpDraftCleanup();
        Register(
            NotificationCleanupJob.JobName,
            RecurringJobIds.NotificationsCleanup,
            Job.FromExpression<NotificationCleanupJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(notificationSettings.Cron, "0 4 * * *"));
        Register(
            UserCleanupJob.JobName,
            RecurringJobIds.UsersCleanup,
            Job.FromExpression<UserCleanupJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(userSettings.Cron, "0 3 * * *"));
        Register(
            PendingBodyGoalsJob.JobName,
            RecurringJobIds.PendingBodyGoals,
            Job.FromExpression<PendingBodyGoalsJob>(job => job.Execute(CancellationToken.None)),
            "*/15 * * * *");
        Register(
            UserLoginEventCleanupJob.JobName,
            RecurringJobIds.UserLoginEventsCleanup,
            Job.FromExpression<UserLoginEventCleanupJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(userLoginEventSettings.Cron, "0 3 * * *"),
            userLoginEventSettings.Enabled);
        RegisterSessionCleanup();
        RegisterTelemetryCleanupJobs(marketingAttributionSettings, fastingTelemetrySettings);
    }

    private void RegisterAnalysisJobs() {
        Register(WeeklyNutritionAnalysisSchedulerJob.JobName, RecurringJobIds.WeeklyAnalysisScheduler,
            Job.FromExpression<WeeklyNutritionAnalysisSchedulerJob>(job => job.Execute(CancellationToken.None)),
            "*/5 * * * *", analysis?.SchedulerEnabled == true);
        Register(WeeklyNutritionAnalysisProcessingJob.JobName, RecurringJobIds.WeeklyAnalysisProcessing,
            Job.FromExpression<WeeklyNutritionAnalysisProcessingJob>(job => job.Execute(CancellationToken.None)),
            "* * * * *", analysis?.ProcessingEnabled == true);
        Register(WeeklyNutritionAnalysisNotificationJob.JobName, RecurringJobIds.WeeklyAnalysisNotification,
            Job.FromExpression<WeeklyNutritionAnalysisNotificationJob>(job => job.Execute(CancellationToken.None)),
            "*/5 * * * *", analysis?.NotificationEnabled == true);
    }

    private void RegisterReminderJobs() {
        Register(
            ClientTaskReminderJob.JobName,
            RecurringJobIds.ClientTaskReminders,
            Job.FromExpression<ClientTaskReminderJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(clientTaskReminderOptions.Value.Cron, "0 * * * *"),
            clientTaskReminderOptions.Value.Enabled);
        Register(
            WeeklyGoalReminderJob.JobName,
            RecurringJobIds.WeeklyGoalReminders,
            Job.FromExpression<WeeklyGoalReminderJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(weeklyGoalReminderOptions.Value.Cron, "*/15 * * * *"),
            weeklyGoalReminderOptions.Value.Enabled);
        Register(
            PersonalReminderJob.JobName,
            RecurringJobIds.PersonalReminders,
            Job.FromExpression<PersonalReminderJob>(job => job.Execute(CancellationToken.None)),
            "* * * * *");
    }

    private void RegisterSessionCleanup() =>
        Register(
            UserSessionCleanupJob.JobName,
            RecurringJobIds.UserSessionsCleanup,
            Job.FromExpression<UserSessionCleanupJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(userSessionCleanupOptions?.Value.Cron, "15 3 * * *"),
            userSessionCleanupOptions?.Value.Enabled ?? true);

    private void RegisterAdminMcpDraftCleanup() =>
        Register(
            AdminMcpDraftCleanupJob.JobName,
            RecurringJobIds.AdminMcpDraftsCleanup,
            Job.FromExpression<AdminMcpDraftCleanupJob>(job => job.Execute(CancellationToken.None)),
            "45 3 * * *");

    private void RegisterBillingJobs() {
        Register(
            BillingCancellationEmailJob.JobName,
            RecurringJobIds.BillingCancellationEmail,
            Job.FromExpression<BillingCancellationEmailJob>(job => job.Execute(CancellationToken.None)),
            "* * * * *");
        Register(
            BillingCancellationTelegramJob.JobName,
            RecurringJobIds.BillingCancellationTelegram,
            Job.FromExpression<BillingCancellationTelegramJob>(job => job.Execute(CancellationToken.None)),
            "* * * * *");
        Register(
            BillingWebhookInboxJob.JobName,
            RecurringJobIds.BillingWebhookInbox,
            Job.FromExpression<BillingWebhookInboxJob>(job => job.Execute(CancellationToken.None)),
            "* * * * *");
        Register(
            PaddleNotificationRecoveryJob.JobName,
            RecurringJobIds.PaddleNotificationRecovery,
            Job.FromExpression<PaddleNotificationRecoveryJob>(job => job.Execute(CancellationToken.None)),
            "17 * * * *");
    }

    private void RegisterTelemetryCleanupJobs(
        MarketingAttributionCleanupOptions marketingAttributionSettings,
        FastingTelemetryCleanupOptions fastingTelemetrySettings) {
        Register(
            MarketingAttributionCleanupJob.JobName,
            RecurringJobIds.MarketingAttributionCleanup,
            Job.FromExpression<MarketingAttributionCleanupJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(marketingAttributionSettings.Cron, "30 3 * * *"),
            marketingAttributionSettings.Enabled);
        Register(
            FastingTelemetryCleanupJob.JobName,
            RecurringJobIds.FastingTelemetryCleanup,
            Job.FromExpression<FastingTelemetryCleanupJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(fastingTelemetrySettings.Cron, "45 3 * * *"),
            fastingTelemetrySettings.Enabled);
    }

    private void RegisterAchievementOutboxJob(AchievementEvaluationOutboxOptions settings) =>
        Register(
            AchievementEvaluationOutboxJob.JobName,
            RecurringJobIds.AchievementEvaluationOutbox,
            Job.FromExpression<AchievementEvaluationOutboxJob>(job => job.Execute(CancellationToken.None)),
            ResolveCron(settings.Cron, "* * * * *"),
            settings.Enabled);

    private void Register(string name, string id, Job job, string cron, bool enabled = true) {
        recurringJobManager.AddOrUpdate(id, job, cron, new RecurringJobOptions { TimeZone = TimeZoneInfo.Utc });
        health.RecordSchedule(name, cron, enabled);
    }

    private static string ResolveCron(string? configuredCron, string fallbackCron) =>
        string.IsNullOrWhiteSpace(configuredCron) ? fallbackCron : configuredCron;
}
