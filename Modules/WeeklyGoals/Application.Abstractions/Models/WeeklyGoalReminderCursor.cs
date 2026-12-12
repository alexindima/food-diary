using FoodDiary.Modules.WeeklyGoals.Domain.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Models;

public sealed record WeeklyGoalReminderCursor(DateTime WeekStartUtc, WeeklyGoalId Id);
