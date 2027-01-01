using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Application.Abstractions.Common;
using FoodDiary.Modules.Fasting.Application.Services;
using FoodDiary.Modules.Fasting.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Query;
using System.Linq.Expressions;
using System.Runtime.CompilerServices;

namespace FoodDiary.Modules.Fasting.Infrastructure.Persistence;

public sealed class FastingOccurrenceRepository(DbSet<FastingOccurrence> entries, IUserFastingReminderReadService users) : IFastingOccurrenceRepository {
    private static readonly Expression<Func<FastingOccurrence, FastingOccurrenceReadModel>> ReadModelProjection =
        occurrence => new FastingOccurrenceReadModel(
            occurrence.Id,
            occurrence.PlanId,
            new FastingPlanReadModel(
                occurrence.Plan.Id,
                occurrence.Plan.UserId,
                occurrence.Plan.Type,
                occurrence.Plan.Status,
                occurrence.Plan.Protocol,
                occurrence.Plan.Title,
                occurrence.Plan.StartedAtUtc,
                occurrence.Plan.StoppedAtUtc,
                occurrence.Plan.IntermittentFastHours,
                occurrence.Plan.IntermittentEatingWindowHours,
                occurrence.Plan.ExtendedTargetHours,
                occurrence.Plan.CyclicFastDays,
                occurrence.Plan.CyclicEatDays,
                occurrence.Plan.CyclicEatDayFastHours,
                occurrence.Plan.CyclicEatDayEatingWindowHours,
                occurrence.Plan.CyclicAnchorDateUtc,
                occurrence.Plan.CyclicNextPhaseDateUtc),
            occurrence.UserId,
            occurrence.Kind,
            occurrence.Status,
            occurrence.SequenceNumber,
            occurrence.ScheduledForUtc,
            occurrence.StartedAtUtc,
            occurrence.EndedAtUtc,
            occurrence.InitialTargetHours,
            occurrence.AddedTargetHours,
            occurrence.Notes,
            occurrence.CheckInAtUtc,
            occurrence.HungerLevel,
            occurrence.EnergyLevel,
            occurrence.MoodLevel,
            occurrence.Symptoms,
            occurrence.CheckInNotes,
            occurrence.DurationRevision);

    public async Task<FastingNotificationPage> GetNotificationPageAsync(
        DateTime nowUtc, FastingNotificationCursor? after, int limit, CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(limit);
        IQueryable<FastingOccurrence> query = entries.AsNoTracking().Where(occurrence =>
            occurrence.Status == FastingOccurrenceStatus.Active && occurrence.Plan.Status == FastingPlanStatus.Active &&
            (occurrence.Kind == FastingOccurrenceKind.FastDay || occurrence.Kind == FastingOccurrenceKind.FastingWindow) &&
            occurrence.Plan.UserId == occurrence.UserId && occurrence.StartedAtUtc <= nowUtc &&
            (occurrence.NotificationsProcessedThroughUtc == null || occurrence.NotificationsProcessedThroughUtc < nowUtc));
        if (after is not null) {
            query = query.Where(occurrence => EF.Functions.GreaterThan(
                ValueTuple.Create(occurrence.StartedAtUtc, occurrence.Id), ValueTuple.Create(after.StartedAtUtc, after.Id)));
        }

        var page = await query.OrderBy(occurrence => occurrence.StartedAtUtc).ThenBy(occurrence => occurrence.Id)
            .Take(limit)
            .Select(occurrence => new {
                occurrence.Id,
                occurrence.UserId,
                occurrence.StartedAtUtc,
                occurrence.NotificationsProcessedThroughUtc,
                Target = occurrence.InitialTargetHours + occurrence.AddedTargetHours,
                HasCheckIn = occurrence.CheckInAtUtc.HasValue,
            }).ToListAsync(cancellationToken);
        if (page.Count == 0) {
            return new FastingNotificationPage([], Next: null);
        }

        // Advance over the raw page even if all users are missing or no boundary is due.
        FastingNotificationCursor? next = page.Count == limit
            ? new FastingNotificationCursor(page[^1].StartedAtUtc, page[^1].Id)
            : null;
        IReadOnlyDictionary<UserId, UserFastingReminderModel> settings = await users.GetReminderSettingsAsync(
            page.Select(row => row.UserId).Distinct().ToArray(), cancellationToken);
        FastingOccurrenceId[] candidates = [.. page.Where(row => settings.TryGetValue(row.UserId, out UserFastingReminderModel? user) &&
            new FastingNotificationTiming(row.StartedAtUtc, row.NotificationsProcessedThroughUtc, row.Target, row.HasCheckIn)
                .MayBeDue(user.ReminderDelays, nowUtc)).Select(row => row.Id)];
        if (candidates.Length == 0) {
            return new FastingNotificationPage([], next);
        }

        // Load only potential writes. Preserve the concurrency tokens used when staging progress.
        List<FastingOccurrence> occurrences = await query.Where(occurrence => Enumerable.Contains(candidates, occurrence.Id))
            .Include(occurrence => occurrence.Plan)
            .OrderBy(occurrence => occurrence.StartedAtUtc).ThenBy(occurrence => occurrence.Id)
            .ToListAsync(cancellationToken);
        return new FastingNotificationPage([.. occurrences
            .Where(occurrence => settings.ContainsKey(occurrence.UserId))
            .Select(occurrence => new FastingActiveOccurrenceModel(occurrence, settings[occurrence.UserId].ReminderDelays))], next);
    }

    public void StageNotificationProgress(FastingOccurrence occurrence, DateTime throughUtc) {
        // Attach just the due occurrence, not its detached plan graph. The old
        // progress and active status fence concurrent runs in the shared save.
        entries.Entry(occurrence).State = EntityState.Unchanged;
        occurrence.AdvanceNotificationProgress(throughUtc);
    }

    public async Task<FastingOccurrence?> GetCurrentAsync(UserId userId, bool asTracking = false, CancellationToken cancellationToken = default) {
        IIncludableQueryable<FastingOccurrence, FastingPlan> query = (asTracking
            ? entries.AsQueryable()
            : entries.AsNoTracking())
            .Include(occurrence => occurrence.Plan);

        return await query
            .Where(occurrence => occurrence.UserId == userId && occurrence.Status == FastingOccurrenceStatus.Active)
            .OrderByDescending(occurrence => occurrence.StartedAtUtc)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public Task<FastingNotificationState?> GetActiveNotificationStateAsync(UserId userId, CancellationToken cancellationToken) =>
        entries.AsNoTracking()
            .Where(occurrence => occurrence.UserId == userId && occurrence.Plan.UserId == userId &&
                occurrence.Status == FastingOccurrenceStatus.Active && occurrence.Plan.Status == FastingPlanStatus.Active)
            .OrderByDescending(occurrence => occurrence.StartedAtUtc)
            .ThenByDescending(occurrence => occurrence.Id)
            .Select(occurrence => new FastingNotificationState(
                occurrence.Id, occurrence.StartedAtUtc, occurrence.Kind,
                occurrence.InitialTargetHours + occurrence.AddedTargetHours, occurrence.DurationRevision, occurrence.CheckInAtUtc.HasValue))
            .FirstOrDefaultAsync(cancellationToken);

    public async Task<FastingOccurrenceReadModel?> GetCurrentReadModelAsync(UserId userId, CancellationToken cancellationToken = default) {
        return await entries
            .AsNoTracking()
            .Where(occurrence => occurrence.UserId == userId && occurrence.Status == FastingOccurrenceStatus.Active)
            .OrderByDescending(occurrence => occurrence.StartedAtUtc)
            .Select(ReadModelProjection)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<FastingOccurrence?> GetByIdAsync(
        FastingOccurrenceId id, bool asTracking = false, CancellationToken cancellationToken = default) {
        IQueryable<FastingOccurrence> query = (asTracking
            ? entries
            : entries.AsNoTracking())
            .Include(occurrence => occurrence.Plan);

        return await query.FirstOrDefaultAsync(occurrence => occurrence.Id == id, cancellationToken);
    }

    public async Task<IReadOnlyList<FastingOccurrence>> GetByPlanAsync(
        FastingPlanId planId,
        bool includeCompleted = true,
        CancellationToken cancellationToken = default) {
        IQueryable<FastingOccurrence> query = entries
            .Include(occurrence => occurrence.Plan)
            .AsNoTracking()
            .Where(occurrence => occurrence.PlanId == planId);

        if (!includeCompleted) {
            query = query.Where(occurrence =>
                occurrence.Status == FastingOccurrenceStatus.Active ||
                occurrence.Status == FastingOccurrenceStatus.Scheduled ||
                occurrence.Status == FastingOccurrenceStatus.Postponed);
        }

        return await query
            .OrderBy(occurrence => occurrence.SequenceNumber)
            .ThenBy(occurrence => occurrence.StartedAtUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<FastingOccurrence>> GetByUserAsync(
        UserId userId,
        DateTime? from = null,
        DateTime? to = null,
        FastingOccurrenceStatus? status = null,
        CancellationToken cancellationToken = default) {
        IQueryable<FastingOccurrence> query = BuildByUserQuery(userId, from, to, status);

        return await query
            .OrderByDescending(occurrence => occurrence.StartedAtUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<CompletedFastReadModel>> GetRecentCompletedFastsAsync(
        UserId userId, DateTime fromUtc, DateTime toUtc, int limit, CancellationToken cancellationToken) {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(limit);
        return await entries.AsNoTracking()
            .Where(row => row.UserId == userId && row.Status == FastingOccurrenceStatus.Completed &&
                (row.Kind == FastingOccurrenceKind.FastingWindow || row.Kind == FastingOccurrenceKind.FastDay) &&
                row.EndedAtUtc >= fromUtc && row.EndedAtUtc <= toUtc)
            .OrderByDescending(row => row.EndedAtUtc).ThenByDescending(row => row.Id)
            .Take(limit)
            .Select(row => new CompletedFastReadModel(row.StartedAtUtc, row.EndedAtUtc!.Value))
            .ToListAsync(cancellationToken);
    }

    public async IAsyncEnumerable<FastingOutcomeReadModel> GetOutcomesAsync(
        UserId userId, [EnumeratorCancellation] CancellationToken cancellationToken) {
        IQueryable<FastingOutcomeReadModel> outcomes = entries.AsNoTracking()
            .Where(row => row.UserId == userId)
            .OrderByDescending(row => row.StartedAtUtc).ThenByDescending(row => row.Id)
            .Select(row => new FastingOutcomeReadModel(row.StartedAtUtc, row.EndedAtUtc, row.Kind, row.Status,
                row.InitialTargetHours + row.AddedTargetHours, row.CheckInAtUtc));
        await foreach (FastingOutcomeReadModel outcome in outcomes.AsAsyncEnumerable().WithCancellation(cancellationToken)) {
            yield return outcome;
        }
    }

    public async Task<IReadOnlyList<FastingOccurrenceReadModel>> GetByUserReadModelsAsync(
        UserId userId,
        DateTime? from = null,
        DateTime? to = null,
        FastingOccurrenceStatus? status = null,
        CancellationToken cancellationToken = default) {
        return await BuildByUserQuery(userId, from, to, status)
            .OrderByDescending(occurrence => occurrence.StartedAtUtc)
            .Select(ReadModelProjection)
            .ToListAsync(cancellationToken);
    }

    public async Task<(IReadOnlyList<FastingOccurrence> Items, int TotalItems)> GetPagedByUserAsync(
        UserId userId,
        int page,
        int limit,
        DateTime? from = null,
        DateTime? to = null,
        FastingOccurrenceStatus? status = null,
        CancellationToken cancellationToken = default) {
        int normalizedPage = PaginationPolicy.NormalizePage(page);
        int normalizedLimit = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1, maxPageSize: 50);
        IQueryable<FastingOccurrence> query = BuildByUserQuery(userId, from, to, status);
        int totalItems = await query.CountAsync(cancellationToken);
        List<FastingOccurrence> items = await query
            .OrderByDescending(occurrence => occurrence.StartedAtUtc)
            .ThenByDescending(occurrence => occurrence.Id)
            .Skip((normalizedPage - 1) * normalizedLimit)
            .Take(normalizedLimit)
            .ToListAsync(cancellationToken);

        return (items, totalItems);
    }

    public async Task<(IReadOnlyList<FastingOccurrenceReadModel> Items, int TotalItems)> GetPagedByUserReadModelsAsync(
        UserId userId,
        int page,
        int limit,
        DateTime? from = null,
        DateTime? to = null,
        FastingOccurrenceStatus? status = null,
        Guid? sessionId = null,
        CancellationToken cancellationToken = default) {
        int normalizedPage = PaginationPolicy.NormalizePage(page);
        int normalizedLimit = PaginationPolicy.NormalizePageSize(limit, defaultPageSize: 1, maxPageSize: 50);
        IQueryable<FastingOccurrence> query = BuildByUserQuery(userId, from, to, status);
        if (sessionId is { } id) {
            var occurrenceId = new FastingOccurrenceId(id);
            query = query.Where(occurrence => occurrence.Id == occurrenceId);
        }
        int totalItems = await query.CountAsync(cancellationToken);
        List<FastingOccurrenceReadModel> items = await query
            .OrderByDescending(occurrence => occurrence.StartedAtUtc)
            .ThenByDescending(occurrence => occurrence.Id)
            .Skip((normalizedPage - 1) * normalizedLimit)
            .Take(normalizedLimit)
            .Select(ReadModelProjection)
            .ToListAsync(cancellationToken);

        return (items, totalItems);
    }

    private IQueryable<FastingOccurrence> BuildByUserQuery(
        UserId userId,
        DateTime? from,
        DateTime? to,
        FastingOccurrenceStatus? status) {
        IQueryable<FastingOccurrence> query = entries
            .Include(occurrence => occurrence.Plan)
            .AsNoTracking()
            .Where(occurrence => occurrence.UserId == userId);

        if (from.HasValue) {
            query = query.Where(occurrence => occurrence.StartedAtUtc >= from.Value);
        }

        if (to.HasValue) {
            query = query.Where(occurrence => occurrence.StartedAtUtc <= to.Value);
        }

        if (status.HasValue) {
            query = query.Where(occurrence => occurrence.Status == status.Value);
        }

        return query;
    }

    public async Task AddAsync(FastingOccurrence occurrence, CancellationToken cancellationToken = default) {
        await entries.AddAsync(occurrence, cancellationToken);
    }

    public async Task UpdateAsync(FastingOccurrence occurrence, CancellationToken cancellationToken = default) {
        entries.Update(occurrence);
        await Task.CompletedTask;
    }
}
