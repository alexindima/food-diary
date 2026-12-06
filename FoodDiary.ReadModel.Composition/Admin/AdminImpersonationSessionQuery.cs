using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Admin;

public sealed class AdminImpersonationSessionQuery(ICompositionReadContext context) : IAdminImpersonationSessionQuery {
    private const string LikeEscapeCharacter = "\\";

    public async Task<(IReadOnlyList<AdminImpersonationSessionReadModel> Items, int TotalItems)> GetPagedAsync(
        int page,
        int limit,
        string? search,
        CancellationToken cancellationToken = default, DateTimeOffset? fromUtc = null, DateTimeOffset? toUtc = null, Guid? actorId = null, Guid? targetId = null, string? sort = null) {
        int pageNumber = PaginationPolicy.NormalizePage(page);
        int pageSize = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1);

        var query =
            from session in context.AdminImpersonationSessions.AsNoTracking()
            join actor in context.Users.AsNoTracking() on session.ActorUserId equals actor.Id
            join target in context.Users.AsNoTracking() on session.TargetUserId equals target.Id
            select new { session, actor, target };

        if (!string.IsNullOrWhiteSpace(search)) {
            string term = $"%{EscapeLikePattern(search)}%";
            query = query.Where(item =>
                (item.actor.Email != null && EF.Functions.ILike(item.actor.Email, term, LikeEscapeCharacter)) ||
                (item.target.Email != null && EF.Functions.ILike(item.target.Email, term, LikeEscapeCharacter)) ||
                EF.Functions.ILike(item.session.Reason, term, LikeEscapeCharacter) ||
                EF.Functions.ILike(item.session.ActorIpAddress ?? string.Empty, term, LikeEscapeCharacter));
        }

        if (fromUtc.HasValue) { DateTime start = fromUtc.Value.UtcDateTime; query = query.Where(item => item.session.StartedAtUtc >= start); }
        if (toUtc.HasValue) { DateTime end = toUtc.Value.UtcDateTime; query = query.Where(item => item.session.StartedAtUtc < end); }
        if (actorId.HasValue) { var actor = new UserId(actorId.Value); query = query.Where(item => item.session.ActorUserId == actor); }
        if (targetId.HasValue) { var target = new UserId(targetId.Value); query = query.Where(item => item.session.TargetUserId == target); }
        int total = await query.CountAsync(cancellationToken);
        var ordered = sort switch {
            "started-asc" => query.OrderBy(item => item.session.StartedAtUtc),
            "started-desc" => query.OrderByDescending(item => item.session.StartedAtUtc),
            "actor-asc" => query.OrderBy(item => item.actor.Email == null).ThenBy(item => item.actor.Email),
            "actor-desc" => query.OrderBy(item => item.actor.Email == null).ThenByDescending(item => item.actor.Email),
            "target-asc" => query.OrderBy(item => item.target.Email == null).ThenBy(item => item.target.Email),
            "target-desc" => query.OrderBy(item => item.target.Email == null).ThenByDescending(item => item.target.Email),
            _ => query.OrderByDescending(item => item.session.StartedAtUtc),
        };
        List<AdminImpersonationSessionReadModel> items = await ordered
            .ThenBy(item => item.session.Id)
            .Skip((pageNumber - 1) * pageSize)
            .Take(pageSize)
            .Select(item => new AdminImpersonationSessionReadModel(
                item.session.Id,
                item.actor.Id.Value,
                item.actor.Email,
                item.target.Id.Value,
                item.target.Email,
                item.session.Reason,
                item.session.ActorIpAddress,
                item.session.ActorUserAgent,
                item.session.StartedAtUtc))
            .ToListAsync(cancellationToken);

        return (items, total);
    }

    private static string EscapeLikePattern(string value) {
        return value
            .Trim()
            .Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);
    }
}
