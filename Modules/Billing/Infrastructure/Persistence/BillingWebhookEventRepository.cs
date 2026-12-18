using FoodDiary.Modules.Billing.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using System.Text.Json;

namespace FoodDiary.Modules.Billing.Infrastructure.Persistence;

public sealed class BillingWebhookEventRepository(DbSet<BillingWebhookEvent> webhookEvents, TimeProvider? timeProvider = null,
    Func<CancellationToken, Task>? synchronizeTransactionAsync = null, Func<bool>? hasActiveTransaction = null)
    : IBillingWebhookEventReadRepository, IBillingWebhookEventWriteRepository {
    private readonly TimeProvider _timeProvider = timeProvider ?? TimeProvider.System;

    public async Task<bool> HasPendingActivationAsync(string provider, string customerId, CancellationToken cancellationToken) {
        await SynchronizeTransactionAsync(cancellationToken);
        // Match only normalized subscription events. Invoice history must never reserve a checkout.
        string active = ActivationFilter(customerId, "active");
        string trial = ActivationFilter(customerId, "trialing");
        return await webhookEvents.AsNoTracking().AnyAsync(item =>
            item.Provider == provider &&
            (item.Status == BillingWebhookEvent.ReceivedStatus || item.Status == BillingWebhookEvent.FailedStatus) &&
            item.ParsedEventJson != null &&
            (EF.Functions.JsonContains(item.ParsedEventJson, active) || EF.Functions.JsonContains(item.ParsedEventJson, trial)),
            cancellationToken);
    }

    private static string ActivationFilter(string customerId, string status) =>
        JsonSerializer.Serialize(new { ExternalCustomerId = customerId, UpdatesSubscription = true, Status = status });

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

    public async Task<bool> WasProcessedForAgreementAsync(
        string provider, string externalSubscriptionId, DateTime throughUtc, CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await webhookEvents.AnyAsync(item => item.Provider == provider &&
            item.ExternalObjectId == externalSubscriptionId && item.Status == BillingWebhookEvent.ProcessedStatus &&
            item.ProcessedAtUtc <= throughUtc, cancellationToken);
    }

    public async Task<BillingWebhookEvent?> FindByEventIdAsync(string provider, string eventId, CancellationToken cancellationToken) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await webhookEvents.AsNoTracking()
            .SingleOrDefaultAsync(item => item.Provider == provider && item.EventId == eventId, cancellationToken);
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

    public async Task<BillingWebhookEvent?> GetByIdForUpdateAsync(BillingWebhookEventId id, CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        if (hasActiveTransaction?.Invoke() != true) {
            throw new InvalidOperationException("A webhook inbox lock requires an active billing transaction.");
        }
        // A payment can bind the event to a user after another worker chose its fallback key.
        // Every writer locks this stable row before checking eligibility and applying effects.
        Guid storedId = id.Value;
        bool alreadyTracked = webhookEvents.Local.Any(item => item.Id == storedId);
        BillingWebhookEvent? current = await webhookEvents
            .FromSql($"""SELECT * FROM "BillingWebhookEvents" WHERE "Id" = {storedId} FOR UPDATE""")
            .AsTracking()
            .SingleOrDefaultAsync(cancellationToken);
        if (alreadyTracked && current is not null) {
            await webhookEvents.Entry(current).ReloadAsync(cancellationToken);
        }
        return current;
    }

    public async Task<IReadOnlyList<BillingWebhookEvent>> GetPendingAsync(
        int limit,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await webhookEvents.AsNoTracking()
            .Where(webhookEvent =>
                (webhookEvent.Status == BillingWebhookEvent.ReceivedStatus || webhookEvent.Status == BillingWebhookEvent.FailedStatus) &&
                webhookEvent.ErrorMessage != BillingWebhookEvent.ActivationConflictCode &&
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
