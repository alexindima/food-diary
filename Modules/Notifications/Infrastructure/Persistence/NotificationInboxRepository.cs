using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Notifications.Infrastructure.Persistence;

internal sealed class NotificationInboxRepository(NotificationsDbContext context, TimeProvider timeProvider)
    : INotificationInboxReader, INotificationInboxWriter {
    public async Task<IReadOnlyList<NotificationReadModel>> GetPageAsync(
        UserId owner, string? excludedType, string? category, bool unreadOnly, NotificationPageCursor? cursor,
        int limit, CancellationToken cancellationToken) {
        // The immutable pair also disambiguates multiple notifications inserted at the same instant.
        IQueryable<Notification> page = cursor is null ? context.Notifications : context.Notifications.FromSql($"""
            SELECT * FROM "Notifications"
            WHERE ("CreatedOnUtc", "Id") < ({cursor.CreatedAtUtc}, {cursor.Id})
            """);
        page = page.AsNoTracking().Where(item => item.UserId == owner && (excludedType == null || item.Type != excludedType));
        if (unreadOnly) {
            page = page.Where(item => !item.IsRead);
        }
        if (category is not null) {
            string[] types = NotificationCategories.Types(category);
            bool invert = category is NotificationCategories.Other;
            page = page.Where(item => Enumerable.Contains(types, item.Type) != invert);
        }
        return await page.OrderByDescending(item => item.CreatedOnUtc)
            .ThenByDescending(item => item.Id)
            .Take(limit)
            .Select(item => new NotificationReadModel(
                item.Id.Value, item.Type, item.ReferenceId, item.PayloadJson, item.IsRead, item.CreatedOnUtc))
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<Guid>> GetUnreadTaskIdsAsync(
        UserId owner, string? excludedType, Guid taskId, CancellationToken cancellationToken) {
        string task = taskId.ToString("D");
        string reminderPattern = $"v1:{taskId:N}:%";
        return await context.Notifications.AsNoTracking()
            .Where(item => item.UserId == owner && !item.IsRead && (excludedType == null || item.Type != excludedType) &&
                ((item.Type == NotificationTypes.NewClientTask && item.ReferenceId == task) ||
                 (item.Type == NotificationTypes.ClientTaskDueSoon && EF.Functions.Like(item.ReferenceId, reminderPattern))))
            .OrderByDescending(item => item.CreatedOnUtc)
            .ThenByDescending(item => item.Id)
            .Take(50)
            .Select(item => item.Id.Value)
            .ToListAsync(cancellationToken);
    }

    public Task<NotificationBadgeSummary> GetUnreadBadgeAsync(UserId owner, string? excludedType, CancellationToken cancellationToken) =>
        context.Database.SqlQuery<NotificationBadgeSummary>($"""
            SELECT count(*)::int AS "Count", coalesce(bit_xor(hashtextextended("Id"::text, 0)), 0) AS "Membership"
            FROM "Notifications"
            WHERE "UserId" = {owner.Value} AND NOT "IsRead" AND "Type" IS DISTINCT FROM {excludedType}
            """).SingleAsync(cancellationToken);

    public async Task<NotificationInboxSummary> GetSummaryAsync(
        UserId owner, string? excludedType, string? category, CancellationToken cancellationToken) {
        // Group only known types, so even a long history of legacy event types has bounded output.
        // The membership fingerprint is independent of ordering, clocks and read status.
        string[] known = NotificationCategories.Types(NotificationCategories.Other);
        TypeSummary[] rows = await context.Database.SqlQuery<TypeSummary>($"""
            SELECT count(*)::int AS "Total", (count(*) FILTER (WHERE NOT "IsRead"))::int AS "Unread",
                   bit_xor(hashtextextended("Id"::text, 0)) AS "Membership",
                   CASE WHEN "Type" = ANY ({known}) THEN "Type" ELSE '' END AS "Kind"
            FROM "Notifications"
            WHERE "UserId" = {owner.Value} AND "Type" IS DISTINCT FROM {excludedType}
            GROUP BY 4
            """).ToArrayAsync(cancellationToken);
        var counts = NotificationCategories.All.ToDictionary(key => key, _ => 0, StringComparer.Ordinal);
        long membership = 0;
        int total = 0;
        long categoryMembership = 0;
        int categoryTotal = 0;
        foreach (TypeSummary row in rows) {
            string section = NotificationCategories.Resolve(row.Kind);
            counts[section] += row.Unread;
            total += row.Total;
            membership ^= row.Membership;
            if (string.Equals(section, category, StringComparison.Ordinal)) {
                categoryTotal += row.Total;
                categoryMembership ^= row.Membership;
            }
        }
        return new NotificationInboxSummary(total, membership, counts) {
            CategorySnapshot = category is null ? null : NotificationInboxSummary.ForCategory(category, categoryTotal, categoryMembership),
        };
    }

    public async Task<bool> TryMarkReadAsync(
        UserId owner, string? excludedType, string? category, string? snapshot, CancellationToken cancellationToken) {
        string[] types = category is null ? [] : NotificationCategories.Types(category);
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        // Keep global snapshots from older clients valid, but never apply a section token to another section.
        string prefix = category is not null && snapshot?.StartsWith(category + ".", StringComparison.Ordinal) == true
            ? category + "."
            : string.Empty;
        // The check and the write must see the very same committed rows, including backdated arrivals.
        // Pre-pagination clients can still submit the original parameterless operation.
        bool[] result = await context.Database.SqlQuery<bool>($"""
            WITH guard AS (
                SELECT {snapshot is null} OR
                       ({prefix} || count(*)::text || '.' || coalesce(bit_xor(hashtextextended("Id"::text, 0)), 0)::text) = {snapshot ?? string.Empty}
                       AS matches
                FROM "Notifications"
                WHERE "UserId" = {owner.Value} AND "Type" IS DISTINCT FROM {excludedType}
                  AND ({prefix.Length == 0} OR ("Type" = ANY ({types})) <> {category is NotificationCategories.Other})
            ), marked AS (
                UPDATE "Notifications" SET "IsRead" = TRUE, "ReadAtUtc" = {now}, "ModifiedOnUtc" = {now}
                WHERE (SELECT matches FROM guard) AND "UserId" = {owner.Value} AND NOT "IsRead"
                  AND "Type" IS DISTINCT FROM {excludedType}
                  AND ({category is null} OR ("Type" = ANY ({types})) <> {category is NotificationCategories.Other})
            )
            SELECT matches AS "Value" FROM guard
            """).ToArrayAsync(cancellationToken);
        return result.Single();
    }

    private sealed record TypeSummary(int Total, int Unread, long Membership, string Kind);
}
