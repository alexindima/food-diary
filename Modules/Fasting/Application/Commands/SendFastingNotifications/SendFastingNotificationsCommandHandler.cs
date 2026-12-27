using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.Extensions.Logging;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Mediator;
using FoodDiary.Modules.Fasting.Contracts.Commands.SendFastingNotifications;
using FoodDiary.Modules.Fasting.Application.Services;

namespace FoodDiary.Modules.Fasting.Application.Commands.SendFastingNotifications;

public sealed class SendFastingNotificationsCommandHandler(IFastingOccurrenceWriteRepository fastingOccurrenceRepository,
    IFastingCheckInReadRepository fastingCheckInRepository,
    INotificationDeduplicationService notificationDeduplicationService,
    INotificationWriter notificationWriter,
    INotificationClientRefreshService notificationClientRefreshService,
    IUnitOfWork unitOfWork,
    IPostCommitActionQueue postCommitActionQueue,
    TimeProvider dateTimeProvider,
    ILogger<SendFastingNotificationsCommandHandler> logger) : IRequestHandler<SendFastingNotificationsCommand, int> {
    private const int PageSize = 256;

    public async Task<int> Handle(SendFastingNotificationsCommand request, CancellationToken cancellationToken) {
        DateTime now = dateTimeProvider.GetUtcNow().UtcDateTime;
        FastingNotificationCursor? cursor = null;
        int total = 0;
        do {
            cancellationToken.ThrowIfCancellationRequested();
            FastingNotificationPage page = await fastingOccurrenceRepository.GetNotificationPageAsync(
                now, cursor, PageSize, cancellationToken);
            total += await ProcessPageAsync(page.Candidates, now, cancellationToken);
            cursor = page.Next;
            // This job owns its scope. Release already committed entities after post-commit
            // dispatch so the next page does not scan previous pages in change detection.
            if (cursor is not null && page.Candidates.Count > 0 && !unitOfWork.HasPendingChanges) {
                unitOfWork.DiscardChanges();
            }
        } while (cursor is not null);

        return total;
    }

    private async Task<int> ProcessPageAsync(
        IReadOnlyList<FastingActiveOccurrenceModel> activeOccurrences, DateTime now, CancellationToken cancellationToken) {
        FastingOccurrenceId[] activeOccurrenceIds = [.. activeOccurrences
            .Where(active => active.Occurrence.CheckInAtUtc is null && active.ReminderDelays.DueHours.Any(
                hour => FastingNotificationWindow.IsDue(active.Occurrence, hour, now)))
            .Select(static active => active.Occurrence.Id)];
        IReadOnlyList<FastingCheckIn> checkIns = activeOccurrenceIds.Length == 0
            ? []
            : await fastingCheckInRepository.GetByOccurrenceIdsAsync(activeOccurrenceIds, cancellationToken);
        IReadOnlyDictionary<FastingOccurrenceId, IReadOnlyList<FastingCheckIn>> checkInLookup =
            FastingCheckInLookup.Create(checkIns);
        var usersToPush = new HashSet<UserId>();
        int createdCount = 0;
        bool hasProgress = false;

        foreach (FastingActiveOccurrenceModel active in activeOccurrences) {
            cancellationToken.ThrowIfCancellationRequested();
            FastingOccurrence occurrence = active.Occurrence;
            FastingPlan? plan = occurrence.Plan;
            if (plan is null || plan.Status != FastingPlanStatus.Active) {
                continue;
            }

            checkInLookup.TryGetValue(occurrence.Id, out IReadOnlyList<FastingCheckIn>? occurrenceCheckIns);
            IReadOnlyList<FastingNotificationCandidate> candidates = FastingNotificationCandidatePlanner.GetDueNotifications(
                occurrence, plan, occurrenceCheckIns, now, active.ReminderDelays);
            if (candidates.Count == 0) {
                continue;
            }
            foreach (FastingNotificationCandidate notification in candidates) {
                bool created = await TryCreateAsync(
                    notification,
                    cancellationToken);

                if (created) {
                    usersToPush.Add(notification.UserId);
                    createdCount++;
                }
            }
            // Advance even when an older version already created the feed item.
            // Progress, notification and Web Push outbox share the same commit.
            fastingOccurrenceRepository.StageNotificationProgress(occurrence, now);
            hasProgress = true;
        }

        if (hasProgress) {
            await unitOfWork.SaveChangesAsync(cancellationToken);
        }

        if (usersToPush.Count > 0) {
            UserId[] pushUserIds = [.. usersToPush];
            postCommitActionQueue.Enqueue("fasting.notifications.push", ct => PushAsync(
                pushUserIds,
                ct));
        }

        if (postCommitActionQueue.HasActions) {
            await postCommitActionQueue.FlushAsync(CancellationToken.None);
        }

        if (createdCount > 0) {
            logger.LogInformation(
                "Created {NotificationCount} fasting notifications for {UserCount} users.",
                createdCount,
                usersToPush.Count);
        }

        return createdCount;
    }

    private async Task<bool> TryCreateAsync(
        FastingNotificationCandidate candidate,
        CancellationToken cancellationToken) {
        if (await notificationDeduplicationService.ExistsAsync(
                candidate.UserId,
                candidate.Type,
                candidate.ReferenceId,
                cancellationToken)) {
            return false;
        }

        NotificationRequest notification = FastingNotificationFactory.Create(candidate);
        await notificationWriter.AddAsync(notification, sendWebPush: true, cancellationToken);
        return true;
    }

    private async Task PushAsync(
        IReadOnlyCollection<UserId> usersToPush,
        CancellationToken cancellationToken) {
        foreach (UserId userId in usersToPush) {
            await notificationClientRefreshService
                .RefreshAsync(userId, pushChanged: true, cancellationToken);
        }
    }
}
