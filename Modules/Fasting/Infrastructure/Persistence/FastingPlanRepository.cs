using Microsoft.EntityFrameworkCore.Infrastructure;
using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Application.Abstractions.Common;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Fasting.Infrastructure.Persistence;

public sealed class FastingPlanRepository(
    DbSet<FastingPlan> entries,
    DbSet<FastingOccurrence> occurrences,
    DatabaseFacade database) : IFastingPlanRepository {
    public async Task<(bool HasActivePlan, DateTime? LastEndUtc)> LockForStartAsync(UserId userId, CancellationToken cancellationToken) {
        if (database.CurrentTransaction is null) {
            throw new InvalidOperationException("Fasting starts require an active command transaction.");
        }
        // Different idempotency keys can compete for the same user's timeline, including its first entry.
        string key = $"fasting:start:{userId.Value:N}";
        await database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", cancellationToken);
        bool active = await entries.AsNoTracking().AnyAsync(
            plan => plan.UserId == userId && plan.Status == FastingPlanStatus.Active, cancellationToken);
        if (active) {
            return (true, null);
        }

        DateTime? lastEndUtc = await occurrences.AsNoTracking()
            .Where(occurrence => occurrence.UserId == userId)
            .MaxAsync(occurrence => occurrence.EndedAtUtc, cancellationToken);
        return (false, lastEndUtc);
    }

    public async Task<FastingPlan?> GetActiveAsync(UserId userId, bool asTracking = false, CancellationToken cancellationToken = default) {
        IQueryable<FastingPlan> query = asTracking
            ? entries.AsQueryable()
            : entries.AsNoTracking();

        return await query
            .Where(plan => plan.UserId == userId && plan.Status == FastingPlanStatus.Active)
            .OrderByDescending(plan => plan.StartedAtUtc)
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<FastingPlan?> GetByIdAsync(
        FastingPlanId id, bool asTracking = false, CancellationToken cancellationToken = default) {
        IQueryable<FastingPlan> query = asTracking
            ? entries
            : entries.AsNoTracking();

        return await query.FirstOrDefaultAsync(plan => plan.Id == id, cancellationToken);
    }

    public async Task<IReadOnlyList<FastingPlan>> GetByUserAsync(
        UserId userId,
        FastingPlanType? type = null,
        FastingPlanStatus? status = null,
        CancellationToken cancellationToken = default) {
        IQueryable<FastingPlan> query = entries
            .AsNoTracking()
            .Where(plan => plan.UserId == userId);

        if (type.HasValue) {
            query = query.Where(plan => plan.Type == type.Value);
        }

        if (status.HasValue) {
            query = query.Where(plan => plan.Status == status.Value);
        }

        return await query
            .OrderByDescending(plan => plan.StartedAtUtc)
            .ToListAsync(cancellationToken);
    }

    public async Task AddAsync(FastingPlan plan, CancellationToken cancellationToken = default) {
        await entries.AddAsync(plan, cancellationToken);
    }

    public async Task UpdateAsync(FastingPlan plan, CancellationToken cancellationToken = default) {
        entries.Update(plan);
        await Task.CompletedTask;
    }
}
