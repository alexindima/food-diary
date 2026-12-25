namespace FoodDiary.Modules.Gamification.Application.Models;

public sealed record AchievementMetricSnapshot(
    int LongestStreak,
    int TotalMeals,
    int TotalAcademyArticlesRead,
    int TotalDiaryDays = 0,
    int TotalWaterDays = 0,
    int TotalRecipes = 0) {
    internal StreakMilestones? Milestones { get; init; }
}
