using System.Runtime.InteropServices;
using FoodDiary.Modules.Notifications.Infrastructure.Services;
using FoodDiary.Modules.Notifications.PersistenceModel;
using FoodDiary.Outbox.Infrastructure.Options;
using FoodDiary.Outbox.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace FoodDiary.Modules.Notifications.Infrastructure.Persistence;

internal sealed class NotificationWebPushOutboxProcessor(
    DbContext context,
    DbSet<NotificationWebPushOutboxMessage> messages,
    IWebPushNotificationSender webPushNotificationSender,
    IOptions<OutboxProcessingOptions> options,
    TimeProvider timeProvider,
    ILogger<NotificationWebPushOutboxProcessor> logger,
    IFastingPushEligibility fastingEligibility,
    IWeeklyGoalPushEligibility weeklyGoalEligibility,
    Action? ensureCleanEntry = null,
    IClientTaskPushEligibility? clientTaskEligibility = null,
    IPersonalReminderPushEligibility? personalEligibility = null) : INotificationWebPushOutboxProcessor {
    public bool IsDeliveryPaused => webPushNotificationSender.IsDeliveryPaused;

    public Task<int> ProcessDueAsync(int batchSize, CancellationToken cancellationToken = default) {
        if (IsDeliveryPaused) {
            cancellationToken.ThrowIfCancellationRequested();
            return Task.FromResult(0);
        }
        Queue<Recipient>? recipients = null;
        DateTime? deferredUntilUtc = null;
        return OutboxProcessingEngine.ProcessDueAsync(
            context,
            messages,
            "\"NotificationWebPushOutbox\"",
            "notification_web_push",
            batchSize,
            options.Value,
            timeProvider,
            async (message, token) => {
                deferredUntilUtc = null;
                DateTime now = timeProvider.GetUtcNow().UtcDateTime;
                Notification notification = message.Notification;
                if (notification.Type is NotificationTypes.EatingWindowStarted or NotificationTypes.FastingWindowStarted
                    or NotificationTypes.FastingCompleted or NotificationTypes.FastingCheckInReminder) {
                    if (!NotificationTestReference.Matches(notification.Type, notification.ReferenceId) &&
                        !await fastingEligibility.IsCurrentAsync(notification.UserId, notification.Type, notification.ReferenceId, now, token)) {
                        // Complete stale work without recording a delivery attempt or deleting the feed item.
                        return;
                    }
                }
                if (notification.Type is NotificationTypes.MealReminder or NotificationTypes.WeightReminder) {
                    ArgumentNullException.ThrowIfNull(personalEligibility);
                    if (!await personalEligibility.CanDeliverAsync(notification.UserId, notification.Type,
                            notification.ReferenceId, notification.CreatedOnUtc, now, token)) {
                        return;
                    }
                }
                if (notification.Type is NotificationTypes.WeeklyGoalReminder &&
                    !NotificationTestReference.Matches(notification.Type, notification.ReferenceId) &&
                    !await weeklyGoalEligibility.CanDeliverAsync(notification.UserId, notification.ReferenceId, now, token)) {
                    return;
                }
                if (notification.Type is NotificationTypes.ClientTaskDueSoon &&
                    !NotificationTestReference.Matches(notification.Type, notification.ReferenceId)) {
                    // Legacy reminders cannot be bound to a still-open task. Keep the feed entry only.
                    if (notification.ReferenceId is not { Length: > 0 } referenceId) {
                        return;
                    }
                    ArgumentNullException.ThrowIfNull(clientTaskEligibility);
                    if (!await clientTaskEligibility.CanDeliverAsync(notification.UserId, referenceId, now, token)) {
                        return;
                    }
                }
                message.RecordDeliveryAttempt(now);
                WebPushDeliveryOutcome outcome = await webPushNotificationSender.SendBatchAsync(notification,
                    message.GetCompletedSubscriptionIds(), token);
                message.RecordCompletedSubscriptions(outcome.CompletedSubscriptionIds);
                deferredUntilUtc = outcome.DeferredUntilUtc;
                if (deferredUntilUtc.HasValue) {
                    return;
                }
                if (outcome.RequiresRetry) {
                    throw new HttpRequestException("Web push delivery has unfinished subscriptions.");
                }
            },
            static message => message.NotificationId.Value,
            logger,
            messages.Include(message => message.Notification),
            cancellationToken, ensureCleanEntry: ensureCleanEntry,
            selectMessageIdsAsync: SelectNextMessageIdsAsync,
            tryRecordProgress: static (message, cancellation) => {
                if (cancellation is not WebPushDeliveryInterruptedException partial) {
                    return false;
                }
                message.RecordCompletedSubscriptions(partial.CompletedSubscriptionIds);
                return true;
            },
            getDeferredUntilUtc: _ => deferredUntilUtc);

        async Task<IReadOnlyCollection<Guid>> SelectNextMessageIdsAsync(DateTime nowUtc, CancellationToken token) {
            // Plan after the shared scope guard, then check availability again before each fenced claim.
            recipients ??= await LoadRecipientsAsync(nowUtc, batchSize, token);
            while (recipients.TryDequeue(out Recipient recipient)) {
                // The plan carries one ID per recipient. Only later turns need a fresh lookup.
                // The scoped claim still verifies readiness and the lease under a row lock.
                Guid? id = recipient.FirstMessageId ?? await DueAt(nowUtc)
                    .Where(message => message.Notification.UserId == recipient.UserId)
                    .OrderBy(message => message.CreatedOnUtc).ThenBy(message => message.Id)
                    .Select(message => (Guid?)message.Id)
                    .FirstOrDefaultAsync(token);
                if (!id.HasValue) {
                    continue;
                }
                if (recipient.Remaining > 1) {
                    recipients.Enqueue(recipient with { Remaining = recipient.Remaining - 1, FirstMessageId = null });
                }
                return [id.Value];
            }
            return [];
        }
    }

    private IQueryable<NotificationWebPushOutboxMessage> DueAt(DateTime nowUtc) =>
        messages.AsNoTracking().Where(message => message.ProcessedOnUtc == null && message.DeadLetteredOnUtc == null &&
            message.NextAttemptOnUtc <= nowUtc && (message.LockedUntilUtc == null || message.LockedUntilUtc <= nowUtc));

    private async Task<Queue<Recipient>> LoadRecipientsAsync(DateTime nowUtc, int batchSize, CancellationToken cancellationToken) {
        // Each batch starts from persisted service times, including failed attempts. Within
        // the batch, one turn per recipient precedes any second attempt for that recipient.
        IQueryable<NotificationWebPushOutboxMessage> due = DueAt(nowUtc);
        IQueryable<UserId> activeUsers = due.Select(message => message.Notification.UserId);
        var eligible = due.GroupBy(message => message.Notification.UserId)
            .Select(group => new {
                UserId = group.Key,
                Oldest = group.Min(message => message.CreatedOnUtc),
                Remaining = group.Count(),
                FirstMessageId = group.OrderBy(message => message.CreatedOnUtc).ThenBy(message => message.Id)
                    .Select(message => message.Id).First(),
            });
        var history = messages.AsNoTracking()
            .Where(message => activeUsers.Contains(message.Notification.UserId))
            .GroupBy(message => message.Notification.UserId)
            .Select(group => new {
                UserId = group.Key,
                LastAttemptOnUtc = group.Max(message => message.LastAttemptOnUtc ?? message.ProcessedOnUtc ?? message.DeadLetteredOnUtc),
            });
        List<Recipient> recipients = await (
            from recipient in eligible
            join userHistory in history on recipient.UserId equals userHistory.UserId
            orderby userHistory.LastAttemptOnUtc.HasValue, userHistory.LastAttemptOnUtc, recipient.Oldest, recipient.UserId
            select new Recipient(recipient.UserId, recipient.Remaining, recipient.FirstMessageId))
            .Take(batchSize)
            .ToListAsync(cancellationToken);
        return new Queue<Recipient>(recipients);
    }

    [StructLayout(LayoutKind.Auto)]
    private readonly record struct Recipient(UserId UserId, int Remaining, Guid? FirstMessageId);
}
