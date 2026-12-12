using FoodDiary.Modules.Billing.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;

namespace FoodDiary.Modules.Billing.Infrastructure.Persistence;

public sealed class BillingWebhookEventRepository(DbSet<BillingWebhookEvent> webhookEvents, TimeProvider? timeProvider = null, Func<CancellationToken, Task>? synchronizeTransactionAsync = null) : IBillingWebhookEventReadRepository, IBillingWebhookEventWriteRepository {
    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;
    public async Task<bool> ExistsAsync(
        string provider,
        string eventId,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await webhookEvents
            .AnyAsync(
                webhookEvent => webhookEvent.Provider == provider && webhookEvent.EventId == eventId,
                cancellationToken);
    }

    public Task<BillingWebhookEvent> AddAsync(
        BillingWebhookEvent webhookEvent,
        CancellationToken cancellationToken = default) {
        webhookEvents.Add(webhookEvent);
        return Task.FromResult(webhookEvent);
    }

    public async Task<BillingWebhookEvent?> GetByIdAsync(BillingWebhookEventId id, CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        Guid storedId = id.Value;
        // The first read can predate the serialization lock. A tracking query alone returns stale values.
        if (webhookEvents.Local.FirstOrDefault(item => item.Id == storedId) is { } tracked) {
            EntityEntry<BillingWebhookEvent> entry = webhookEvents.Entry(tracked);
            await entry.ReloadAsync(cancellationToken);
            return entry.State == EntityState.Detached ? null : tracked;
        }
        return await webhookEvents.SingleOrDefaultAsync(webhookEvent => webhookEvent.Id == storedId, cancellationToken);
    }

    public async Task<IReadOnlyList<BillingWebhookEvent>> GetPendingAsync(
        int limit,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await webhookEvents.AsNoTracking()
            .Where(webhookEvent =>
                (webhookEvent.Status == BillingWebhookEvent.ReceivedStatus || webhookEvent.Status == BillingWebhookEvent.FailedStatus) &&
                webhookEvent.AttemptCount < BillingWebhookEvent.MaximumAttempts &&
                (webhookEvent.NextAttemptAtUtc == null || webhookEvent.NextAttemptAtUtc <= _timeProvider.GetUtcNow().UtcDateTime))
            .OrderBy(webhookEvent => webhookEvent.ReceivedAtUtc)
            .Take(limit)
            .ToListAsync(cancellationToken);
    }

    public Task UpdateAsync(BillingWebhookEvent webhookEvent, CancellationToken cancellationToken = default) {
        webhookEvents.Update(webhookEvent);
        return Task.CompletedTask;
    }

    private Task SynchronizeTransactionAsync(CancellationToken cancellationToken) =>
        synchronizeTransactionAsync?.Invoke(cancellationToken) ?? Task.CompletedTask;
}
