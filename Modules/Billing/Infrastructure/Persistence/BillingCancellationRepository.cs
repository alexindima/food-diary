using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using FoodDiary.Modules.Billing.Domain.Contracts;

namespace FoodDiary.Modules.Billing.Infrastructure.Persistence;

public sealed class BillingCancellationRepository(DbSet<BillingCancellation> cancellations,
    Func<CancellationToken, Task> synchronizeTransactionAsync, TimeProvider? timeProvider = null) : IBillingCancellationRepository {
    private readonly TimeProvider _clock = timeProvider ?? TimeProvider.System;

    public async Task<IReadOnlyList<BillingCancellationEmailCandidateModel>> GetPendingConfirmationsAsync(int limit, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        DateTime now = _clock.GetUtcNow().UtcDateTime;
        return await cancellations.AsNoTracking()
            .Where(item => item.ConfirmationEmailHandledAtUtc == null && item.ConfirmationEmailAttemptCount < BillingCancellation.MaximumConfirmationAttempts &&
                (item.ConfirmationEmailNextAttemptAtUtc == null || item.ConfirmationEmailNextAttemptAtUtc <= now))
            .OrderBy(item => item.RequestedAtUtc).ThenBy(item => item.Id)
            .Take(Math.Clamp(limit, 1, 100))
            .Select(item => new BillingCancellationEmailCandidateModel(new BillingCancellationId(item.Id), item.UserId, item.ConfirmationEmailAttemptCount))
            .ToListAsync(cancellationToken);
    }

    public async Task<BillingCancellation?> GetLatestAsync(UserId userId, string provider, string externalSubscriptionId, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        return await cancellations.Where(item => item.UserId == userId && item.Provider == provider &&
                item.ExternalSubscriptionId == externalSubscriptionId)
            .OrderByDescending(item => item.RequestedAtUtc).ThenByDescending(item => item.Id)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<BillingCancellationTelegramCandidateModel>> GetPendingTelegramConfirmationsAsync(int limit, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        DateTime now = _clock.GetUtcNow().UtcDateTime;
        return await cancellations.AsNoTracking()
            .Where(item => item.Provider == BillingProviderNames.TelegramStars && item.ConfirmationTelegramDispatchStartedAtUtc == null &&
                item.ConfirmationTelegramHandledAtUtc == null && item.ConfirmationTelegramAttemptCount < BillingCancellation.MaximumConfirmationAttempts &&
                (item.ConfirmationTelegramNextAttemptAtUtc == null || item.ConfirmationTelegramNextAttemptAtUtc <= now))
            .OrderBy(item => item.RequestedAtUtc).ThenBy(item => item.Id)
            .Take(Math.Clamp(limit, 1, 100))
            .Select(item => new BillingCancellationTelegramCandidateModel(new BillingCancellationId(item.Id), item.UserId, item.ConfirmationTelegramAttemptCount))
            .ToListAsync(cancellationToken);
    }

    public async Task<BillingCancellationTelegramSnapshotModel?> GetTelegramConfirmationAsync(BillingCancellationId id, UserId userId, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        // Recheck the selection after acquiring the user lease. A competing job may have sent or deferred the item.
        DateTime now = _clock.GetUtcNow().UtcDateTime;
        return await cancellations.AsNoTracking().Where(item => item.Id == id.Value && item.UserId == userId &&
            item.ConfirmationTelegramDispatchStartedAtUtc == null &&
            item.ConfirmationTelegramAttemptCount < BillingCancellation.MaximumConfirmationAttempts &&
            (item.ConfirmationTelegramNextAttemptAtUtc == null || item.ConfirmationTelegramNextAttemptAtUtc <= now))
            .Select(item => new BillingCancellationTelegramSnapshotModel(item.Provider, item.ExternalSubscriptionId,
                item.Outcome, item.EffectiveAtUtc, item.ConfirmationTelegramHandledAtUtc))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task StartTelegramDispatchAsync(BillingCancellationTelegramCandidateModel candidate, DateTime now, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        int changed = await cancellations.Where(item => item.Id == candidate.Id.Value && item.UserId == candidate.UserId &&
                item.Provider == BillingProviderNames.TelegramStars && item.ConfirmationTelegramAttemptCount < BillingCancellation.MaximumConfirmationAttempts &&
                (item.ConfirmationTelegramNextAttemptAtUtc == null || item.ConfirmationTelegramNextAttemptAtUtc <= now) &&
                item.ConfirmationTelegramAttemptCount == candidate.AttemptCount && item.ConfirmationTelegramHandledAtUtc == null &&
                item.ConfirmationTelegramDispatchStartedAtUtc == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.ConfirmationTelegramDispatchStartedAtUtc, now), cancellationToken);
        if (changed != 1) {
            throw new InvalidOperationException("Telegram cancellation dispatch is no longer available.");
        }
    }

    public async Task DeferTelegramAsync(BillingCancellationTelegramCandidateModel candidate, DateTime now, bool rejected, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        DateTime? next = BillingCancellation.NextConfirmationAttempt(now, candidate.AttemptCount);
        // Only a definite rejection can clear a recorded dispatch. An uncertain send needs operator review.
        await cancellations.Where(item => item.Id == candidate.Id.Value && item.UserId == candidate.UserId &&
                item.ConfirmationTelegramHandledAtUtc == null && item.ConfirmationTelegramAttemptCount == candidate.AttemptCount &&
                item.Provider == BillingProviderNames.TelegramStars && item.ConfirmationTelegramAttemptCount < BillingCancellation.MaximumConfirmationAttempts &&
                (item.ConfirmationTelegramNextAttemptAtUtc == null || item.ConfirmationTelegramNextAttemptAtUtc <= now) &&
                (rejected ? item.ConfirmationTelegramDispatchStartedAtUtc != null : item.ConfirmationTelegramDispatchStartedAtUtc == null))
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(item => item.ConfirmationTelegramAttemptCount, candidate.AttemptCount + 1)
                .SetProperty(item => item.ConfirmationTelegramNextAttemptAtUtc, next)
                .SetProperty(item => item.ConfirmationTelegramDispatchStartedAtUtc, (DateTime?)null), cancellationToken);
    }

    public async Task DeferEmailAsync(BillingCancellationEmailCandidateModel candidate, DateTime now, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        DateTime? next = BillingCancellation.NextConfirmationAttempt(now, candidate.AttemptCount);
        await cancellations.Where(item => item.Id == candidate.Id.Value && item.UserId == candidate.UserId &&
                item.ConfirmationEmailHandledAtUtc == null && item.ConfirmationEmailAttemptCount == candidate.AttemptCount &&
                item.ConfirmationEmailAttemptCount < BillingCancellation.MaximumConfirmationAttempts &&
                (item.ConfirmationEmailNextAttemptAtUtc == null || item.ConfirmationEmailNextAttemptAtUtc <= now))
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(item => item.ConfirmationEmailAttemptCount, candidate.AttemptCount + 1)
                .SetProperty(item => item.ConfirmationEmailNextAttemptAtUtc, next), cancellationToken);
    }

    public async Task MarkTelegramConfirmationHandledAsync(BillingCancellationId id, UserId userId, DateTime handledAtUtc, CancellationToken cancellationToken) {
        if (handledAtUtc.Kind != DateTimeKind.Utc) {
            throw new ArgumentException("A UTC instant is required.", nameof(handledAtUtc));
        }
        await synchronizeTransactionAsync(cancellationToken);
        // Do not save a pre-HTTP aggregate snapshot over concurrent cancellation, feedback or email updates.
        await cancellations.Where(item => item.Id == id.Value && item.UserId == userId && item.ConfirmationTelegramHandledAtUtc == null)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(item => item.ConfirmationTelegramHandledAtUtc, handledAtUtc)
                .SetProperty(item => item.ConfirmationTelegramDispatchStartedAtUtc, (DateTime?)null)
                .SetProperty(item => item.ConfirmationTelegramNextAttemptAtUtc, (DateTime?)null), cancellationToken);
    }

    public async Task<BillingCancellation?> GetOwnedAsync(BillingCancellationId id, UserId userId, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        return await cancellations.FirstOrDefaultAsync(item => item.Id == id.Value && item.UserId == userId, cancellationToken);
    }

    public async Task AddAsync(BillingCancellation cancellation, CancellationToken cancellationToken) =>
        await cancellations.AddAsync(cancellation, cancellationToken);

    public Task UpdateAsync(BillingCancellation cancellation, CancellationToken cancellationToken) {
        if (cancellations.Entry(cancellation).State == EntityState.Detached) {
            cancellations.Update(cancellation);
        }
        return Task.CompletedTask;
    }
}
