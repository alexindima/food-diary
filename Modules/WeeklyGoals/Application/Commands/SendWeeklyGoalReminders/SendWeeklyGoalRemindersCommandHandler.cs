using FoodDiary.Mediator;
using FoodDiary.Modules.WeeklyGoals.Contracts.Commands.SendWeeklyGoalReminders;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Common;
using FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Models;
using FoodDiary.Modules.WeeklyGoals.Application.Common;
using FoodDiary.Modules.WeeklyGoals.Domain.Entities;

namespace FoodDiary.Modules.WeeklyGoals.Application.Commands.SendWeeklyGoalReminders;

public sealed class SendWeeklyGoalRemindersCommandHandler(
    IWeeklyGoalRepository goalRepository,
    INotificationWriter notificationWriter,
    IWeeklyGoalReminderBatch reminderBatch,
    TimeProvider timeProvider) : IRequestHandler<SendWeeklyGoalRemindersCommand, int> {
    private const int BatchSize = 500;
    public async Task<int> Handle(SendWeeklyGoalRemindersCommand request, CancellationToken cancellationToken) {
        DateTime utcNow = timeProvider.GetUtcNow().UtcDateTime;
        int sent = 0;
        WeeklyGoalReminderCursor? after = null;
        while (true) {
            IReadOnlyList<WeeklyGoal> candidates = await goalRepository.GetReminderCandidatesAsync(
                StartOfWeek(utcNow.AddHours(-14).Subtract(WeeklyGoal.ReminderGracePeriod)),
                StartOfWeek(utcNow.AddHours(14)),
                after,
                BatchSize,
                cancellationToken);
            if (candidates.Count == 0) {
                break;
            }

            WeeklyGoal[] due = [.. candidates.Where(goal => goal.GetDueReminderDate(utcNow).HasValue)];
            if (due.Length > 0) {
                sent += await reminderBatch.ExecuteAsync(due, SendCurrentAsync, cancellationToken);
            }

            if (candidates.Count < BatchSize) {
                break;
            }

            // The enabled set can shrink between page commits. Advance from the last selected row,
            // even when the locked recheck skipped it or found no remaining due reminders.
            WeeklyGoal last = candidates[^1];
            after = new WeeklyGoalReminderCursor(last.WeekStartUtc, last.Id);
        }

        return sent;

        async Task<int> SendCurrentAsync(IReadOnlyList<WeeklyGoal> current, CancellationToken token) {
            int count = 0;
            foreach (WeeklyGoal goal in current) {
                token.ThrowIfCancellationRequested();
                if (goal.GetDueReminderDate(utcNow) is not { } date) {
                    continue;
                }
                await notificationWriter.AddAsync(
                    new NotificationRequest(goal.UserId, NotificationIntent.WeeklyGoalReminder(WeeklyGoalPushEligibility.Reference(goal, date))),
                    sendWebPush: true,
                    token);
                goal.MarkReminderSent(date, utcNow);
                count++;
            }
            return count;
        }
    }

    private static DateTime StartOfWeek(DateTime value) {
        DateTime date = value.Date;
        int daysSinceMonday = ((int)date.DayOfWeek - (int)DayOfWeek.Monday + 7) % 7;
        return DateTime.SpecifyKind(date.AddDays(-daysSinceMonday), DateTimeKind.Utc);
    }
}
