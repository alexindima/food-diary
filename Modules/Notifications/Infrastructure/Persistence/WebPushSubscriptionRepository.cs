using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Notifications.Infrastructure.Persistence;

public sealed class WebPushSubscriptionRepository(DbSet<WebPushSubscription> subscriptions) : IWebPushSubscriptionRepository {
    public Task<bool> HasActiveAsync(UserId userId, DateTime utcNow, CancellationToken cancellationToken) =>
        subscriptions.AsNoTracking().AnyAsync(subscription => subscription.UserId == userId &&
            (subscription.ExpirationTimeUtc == null || subscription.ExpirationTimeUtc > utcNow), cancellationToken);

    public async Task<WebPushSubscription?> GetByEndpointAsync(
        string endpoint,
        bool asTracking = false,
        CancellationToken cancellationToken = default) {
        IQueryable<WebPushSubscription> query = subscriptions;
        if (!asTracking) {
            query = query.AsNoTracking();
        }

        return await query.FirstOrDefaultAsync(x => x.Endpoint == endpoint, cancellationToken);
    }

    public async Task<IReadOnlyList<WebPushSubscription>> GetByUserAsync(UserId userId, CancellationToken cancellationToken = default) {
        return await subscriptions
            .AsNoTracking()
            .Where(x => x.UserId == userId)
            .OrderByDescending(x => x.ModifiedOnUtc ?? x.CreatedOnUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<WebPushSubscriptionReadModel>> GetByUserReadModelsAsync(
        UserId userId,
        CancellationToken cancellationToken = default) {
        return await subscriptions
            .AsNoTracking()
            .Where(x => x.UserId == userId)
            .OrderByDescending(x => x.ModifiedOnUtc ?? x.CreatedOnUtc)
            .Select(x => new WebPushSubscriptionReadModel(
                x.Endpoint,
                x.ExpirationTimeUtc,
                x.Locale,
                x.UserAgent,
                x.CreatedOnUtc,
                x.ModifiedOnUtc,
                WebPushSubscriptionRevision.From(x.Id, x.ModifiedOnUtc)))
            .ToListAsync(cancellationToken);
    }

    public async Task<WebPushSubscription> AddAsync(WebPushSubscription subscription, CancellationToken cancellationToken = default) {
        await subscriptions.AddAsync(subscription, cancellationToken);
        return subscription;
    }

    public Task UpdateAsync(WebPushSubscription subscription, CancellationToken cancellationToken = default) {
        subscriptions.Update(subscription);
        return Task.CompletedTask;
    }

    public Task DeleteAsync(WebPushSubscription subscription, CancellationToken cancellationToken = default) {
        subscriptions.Remove(subscription);
        return Task.CompletedTask;
    }

    public Task DeleteRangeAsync(IReadOnlyCollection<WebPushSubscription> items, CancellationToken cancellationToken = default) {
        if (items.Count == 0) {
            return Task.CompletedTask;
        }

        subscriptions.RemoveRange(items);
        return Task.CompletedTask;
    }
}
