using FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Common;
using FoodDiary.Modules.WeeklyGoals.Domain.Entities;
using FoodDiary.Modules.WeeklyGoals.Domain.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.WeeklyGoals.Infrastructure.Persistence;

internal sealed class EfWeeklyGoalReminderBatch(
    IModuleTransactionCoordinator coordinator,
    WeeklyGoalsDbContext context) : IWeeklyGoalReminderBatch {
    public Task<int> ExecuteAsync(
        IReadOnlyList<WeeklyGoal> candidates,
        Func<IReadOnlyList<WeeklyGoal>, CancellationToken, Task<int>> send,
        CancellationToken cancellationToken) {
        string[] keys = [.. candidates.Select(goal => EfWeeklyGoalTransactionRunner.Key(goal.UserId, goal.WeekStartUtc))];
        WeeklyGoalId[] ids = [.. candidates.Select(goal => goal.Id)];
        return coordinator.ExecuteAsync(async (transaction, token) => {
            await EfWeeklyGoalTransactionRunner.AcquireLocksAsync(keys, transaction, token);
            await context.Database.UseTransactionAsync(transaction, token);
            // A concurrent edit may have disabled, rescheduled or already delivered a selected reminder.
            List<WeeklyGoal> current = await context.WeeklyGoals
                .Where(goal => goal.ReminderEnabled && Enumerable.Contains(ids, goal.Id))
                .OrderBy(goal => goal.Id)
                .ToListAsync(token);
            return await send(current, token);
        }, cancellationToken);
    }
}
