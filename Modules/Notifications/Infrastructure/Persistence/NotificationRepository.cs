using System.Linq.Expressions;
using FoodDiary.Modules.Notifications.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Notifications.Infrastructure.Persistence;

public sealed class NotificationRepository(DbSet<Notification> notifications, TimeProvider timeProvider) : INotificationRepository {
    public async Task<IReadOnlyList<Notification>> GetByUserAsync(
        UserId userId, int limit = 50, CancellationToken cancellationToken = default) {
        return await notifications
            .AsNoTracking()
            .Where(n => n.UserId == userId)
            .OrderByDescending(n => n.CreatedOnUtc)
            .Take(limit)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<NotificationReadModel>> GetByUserReadModelsAsync(
        UserId userId,
        int limit = 50,
        CancellationToken cancellationToken = default) {
        return await notifications
            .AsNoTracking()
            .Where(n => n.UserId == userId)
            .OrderByDescending(n => n.CreatedOnUtc)
            .Take(limit)
            .Select(n => new NotificationReadModel(
                n.Id.Value,
                n.Type,
                n.ReferenceId,
                n.PayloadJson,
                n.IsRead,
                n.CreatedOnUtc))
            .ToListAsync(cancellationToken);
    }

    public async Task<Notification?> GetByIdAsync(
        NotificationId id, bool asTracking = false, CancellationToken cancellationToken = default) {
        IQueryable<Notification> query = notifications;

        if (!asTracking) {
            query = query.AsNoTracking();
        }

        return await query.FirstOrDefaultAsync(n => n.Id == id, cancellationToken);
    }

    public Task<Notification> AddAsync(Notification notification, CancellationToken cancellationToken = default) {
        notifications.Add(notification);
        return Task.FromResult(notification);
    }

    public Task UpdateAsync(Notification notification, CancellationToken cancellationToken = default) {
        notifications.Update(notification);
        return Task.CompletedTask;
    }

    public async Task<bool> ExistsAsync(
        UserId userId,
        string type,
        string referenceId,
        CancellationToken cancellationToken = default) {
        return await notifications
            .AsNoTracking()
            .AnyAsync(
                n => n.UserId == userId &&
                    n.Type == type &&
                    n.ReferenceId == referenceId,
                cancellationToken);
    }

    public async Task<int> GetUnreadCountAsync(UserId userId, CancellationToken cancellationToken = default) {
        return await notifications
            .CountAsync(n => n.UserId == userId && !n.IsRead, cancellationToken);
    }

    public async Task<int> GetUnreadCountAsync(UserId userId, string type, CancellationToken cancellationToken = default) {
        return await notifications
            .CountAsync(n => n.UserId == userId && !n.IsRead && n.Type == type, cancellationToken);
    }

    public async Task MarkAllReadAsync(UserId userId, CancellationToken cancellationToken = default) {
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;

        await notifications
            .Where(n => n.UserId == userId && !n.IsRead)
            .ExecuteUpdateAsync(s => s
                .SetProperty(n => n.IsRead, valueExpression: true)
                .SetProperty(n => n.ReadAtUtc, now)
                .SetProperty(n => n.ModifiedOnUtc, now),
                cancellationToken);
    }

    public async Task<int> DeleteExpiredBatchAsync(
        IReadOnlyCollection<string> transientTypes,
        DateTime transientReadOlderThanUtc,
        DateTime transientUnreadOlderThanUtc,
        DateTime standardReadOlderThanUtc,
        DateTime standardUnreadOlderThanUtc,
        int batchSize,
        CancellationToken cancellationToken = default) {
        if (batchSize <= 0) {
            return 0;
        }

        IQueryable<Notification> expired = notifications.Where(ExpirationPredicate(
            transientTypes, transientReadOlderThanUtc, transientUnreadOlderThanUtc,
            standardReadOlderThanUtc, standardUnreadOlderThanUtc));
        int deleted = 0;
        while (deleted < batchSize) {
            int remaining = batchSize - deleted;
            NotificationId[] candidates = await expired
                .OrderBy(n => n.CreatedOnUtc)
                .ThenBy(n => n.Id)
                .Take(remaining)
                .Select(n => n.Id)
                .ToArrayAsync(cancellationToken);
            if (candidates.Length == 0) {
                break;
            }

            // A concurrent read can restart retention. Keep the full predicate on the DELETE
            // and refill a raced page so the job doesn't mistake it for the end of the backlog.
            deleted += await expired.Where(n => Enumerable.Contains(candidates, n.Id)).ExecuteDeleteAsync(cancellationToken);
            if (candidates.Length < remaining) {
                break;
            }
        }
        return deleted;
    }

    internal static Expression<Func<Notification, bool>> ExpirationPredicate(
        IReadOnlyCollection<string> transientTypes,
        DateTime transientReadOlderThanUtc,
        DateTime transientUnreadOlderThanUtc,
        DateTime standardReadOlderThanUtc,
        DateTime standardUnreadOlderThanUtc) {
        string[] transientTypeList = [.. transientTypes
            .Where(static type => !string.IsNullOrWhiteSpace(type))
            .Distinct(StringComparer.Ordinal)];
        return n =>
            (Enumerable.Contains(transientTypeList, n.Type) &&
             ((n.IsRead && (n.ReadAtUtc ?? n.CreatedOnUtc) < transientReadOlderThanUtc) ||
              (!n.IsRead && n.CreatedOnUtc < transientUnreadOlderThanUtc))) ||
            (!Enumerable.Contains(transientTypeList, n.Type) &&
             ((n.IsRead && (n.ReadAtUtc ?? n.CreatedOnUtc) < standardReadOlderThanUtc) ||
              (!n.IsRead && n.CreatedOnUtc < standardUnreadOlderThanUtc)));
    }
}
