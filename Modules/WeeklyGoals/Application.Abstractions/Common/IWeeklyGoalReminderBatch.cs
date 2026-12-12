using FoodDiary.Modules.WeeklyGoals.Domain.Entities;

namespace FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Common;

/// <summary>Locks the selected user/weeks, reloads the goals, and commits reminders with their notifications.</summary>
public interface IWeeklyGoalReminderBatch {
    Task<int> ExecuteAsync(
        IReadOnlyList<WeeklyGoal> candidates,
        Func<IReadOnlyList<WeeklyGoal>, CancellationToken, Task<int>> send,
        CancellationToken cancellationToken);
}
