using System.Data.Common;
using FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Common;
using FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Models;
using FoodDiary.Modules.WeeklyGoals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.WeeklyGoals.Infrastructure.Persistence;

public sealed class WeeklyGoalRepository(WeeklyGoalsDbContext context, Func<DbTransaction?> currentTransaction) : IWeeklyGoalRepository {
    public async Task<WeeklyGoalReadModel?> GetReadModelAsync(
        UserId userId,
        DateTime weekStartUtc,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await context.WeeklyGoals.AsNoTracking()
            .Where(goal => goal.UserId == userId && goal.WeekStartUtc == weekStartUtc)
            .Select(goal => new WeeklyGoalReadModel(goal.Id, goal.WeekStartUtc, goal.Type, goal.TargetDays,
                goal.ReminderEnabled, goal.ReminderTimeMinutes, goal.TimeZoneOffsetMinutes))
            .SingleOrDefaultAsync(cancellationToken);
    }

    public async Task<WeeklyGoal?> GetAsync(
        UserId userId,
        DateTime weekStartUtc,
        bool asTracking = false,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        IQueryable<WeeklyGoal> query = context.WeeklyGoals;
        if (!asTracking) {
            query = query.AsNoTracking();
        }

        return await query.SingleOrDefaultAsync(
            goal => goal.UserId == userId && goal.WeekStartUtc == weekStartUtc,
            cancellationToken);
    }

    public async Task AddAsync(WeeklyGoal goal, CancellationToken cancellationToken = default) {
        await context.WeeklyGoals.AddAsync(goal, cancellationToken);
    }

    public async Task<IReadOnlyList<WeeklyGoal>> GetReminderCandidatesAsync(
        DateTime earliestWeekStartUtc,
        DateTime latestWeekStartUtc,
        WeeklyGoalReminderCursor? after,
        int limit,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        IQueryable<WeeklyGoal> candidates = context.WeeklyGoals
            .AsNoTracking()
            .Where(goal =>
                goal.ReminderEnabled &&
                goal.WeekStartUtc >= earliestWeekStartUtc &&
                goal.WeekStartUtc <= latestWeekStartUtc);
        if (after is not null) {
            candidates = candidates.Where(goal => EF.Functions.GreaterThan(
                ValueTuple.Create(goal.WeekStartUtc, goal.Id), ValueTuple.Create(after.WeekStartUtc, after.Id)));
        }

        return await candidates
            .OrderBy(goal => goal.WeekStartUtc)
            .ThenBy(goal => goal.Id)
            .Take(limit)
            .ToListAsync(cancellationToken);
    }

    private async Task SynchronizeTransactionAsync(CancellationToken cancellationToken) {
        if (context.Database.IsRelational()) {
            await context.Database.UseTransactionAsync(currentTransaction(), cancellationToken);
        }
    }
}
