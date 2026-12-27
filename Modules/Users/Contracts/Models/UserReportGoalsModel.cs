using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Users.Contracts.Models;

public sealed record UserReportGoalsModel(Guid Id, UserDailyGoals Current, UserGoalTimeline History) {
    public UserDailyGoals GetGoalsForDate(DateOnly date) => History.GetGoalsForDate(date) ?? Current.ForDate(date);
}
