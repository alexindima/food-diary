using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Notifications.Infrastructure.Persistence;

internal sealed class WebPushSubscriptionLock(NotificationsDbContext context) : IWebPushSubscriptionLock {
    internal static string Key(UserId userId) => $"notifications:web-push:{userId.Value:N}";

    public async Task LockUserAsync(UserId userId, CancellationToken cancellationToken) {
        if (context.Database.CurrentTransaction is null) {
            throw new InvalidOperationException("Web push subscription changes require an active transaction.");
        }
        // Also serializes a user's very first registrations, when there are no rows to lock yet.
        string key = Key(userId);
        await context.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", cancellationToken);
    }
}
