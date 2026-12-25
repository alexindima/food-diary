using FoodDiary.Modules.Gamification.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Gamification.Application.Models;

public sealed record BadgeModel(
    string Key,
    string Category,
    int Threshold,
    bool IsEarned,
    string TitleRu = "",
    string TitleEn = "",
    string DescriptionRu = "",
    string DescriptionEn = "",
    string Icon = "trophy",
    DateTime? EarnedAtUtc = null) {
    public AchievementMetric Metric { get; init; }
    public int Progress { get; init; }
}
