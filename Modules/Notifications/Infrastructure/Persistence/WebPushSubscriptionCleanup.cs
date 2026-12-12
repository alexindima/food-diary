using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Notifications.Infrastructure.Persistence;

internal sealed class WebPushSubscriptionCleanup(NotificationsDbContext context) : IWebPushSubscriptionCleanup {
    // Execute standalone conditional deletes. A missing, refreshed or currently edited device is a
    // normal no-op, never a tracked deletion that could roll back the outbox acknowledgement.
    public async Task DeleteExpiredAsync(UserId userId, DateTime utcNow, CancellationToken cancellationToken) {
        string key = WebPushSubscriptionLock.Key(userId);
        await context.Database.ExecuteSqlAsync($"""
            DELETE FROM "WebPushSubscriptions"
            WHERE "UserId" = {userId.Value} AND "ExpirationTimeUtc" <= {utcNow}
              AND pg_try_advisory_xact_lock(hashtextextended({key}, 0))
            """, cancellationToken);
    }

    public async Task DeleteInvalidAsync(UserId userId, WebPushDeliverySubscription subscription, CancellationToken cancellationToken) {
        string key = WebPushSubscriptionLock.Key(userId);
        await context.Database.ExecuteSqlAsync($"""
            DELETE FROM "WebPushSubscriptions"
            WHERE "UserId" = {userId.Value} AND "Id" = {subscription.Id}
              AND "ModifiedOnUtc" IS NOT DISTINCT FROM {subscription.ModifiedOnUtc}
              AND "ExpirationTimeUtc" IS NOT DISTINCT FROM {subscription.ExpirationTimeUtc}
              AND "P256Dh" = {subscription.P256Dh} AND "Auth" = {subscription.Auth}
              AND pg_try_advisory_xact_lock(hashtextextended({key}, 0))
            """, cancellationToken);
    }
}
