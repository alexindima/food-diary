using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Gamification.Application.Queries.GetGamification;
using FoodDiary.Modules.Gamification.Presentation.Responses;
using System.Globalization;

namespace FoodDiary.Modules.Gamification.Presentation.Mappings;

public static class GamificationHttpMappings {
    extension(Guid userId) {
        public GetGamificationQuery ToQuery(string? timeZoneId = null) =>
                new(userId, timeZoneId);
    }

    extension(GamificationModel model) {
        public GamificationHttpResponse ToHttpResponse() =>
                new(
                    model.CurrentStreak,
                    model.LongestStreak,
                    model.TotalMealsLogged,
                    model.HealthScore,
                    model.WeeklyAdherence,
                    model.Badges.Select(b => new BadgeHttpResponse(
                        b.Key,
                        b.Category,
                        b.Threshold,
                        b.IsEarned,
                        IsRussianCulture() ? b.TitleRu : b.TitleEn,
                        IsRussianCulture() ? b.DescriptionRu : b.DescriptionEn,
                        b.Icon,
                        b.EarnedAtUtc,
                        b.Metric.ToString(),
                        b.Progress)).ToList(),
                    model.WeeklyGoalProgress is { } progress
                        ? new WeeklyCalorieGoalProgressHttpResponse(progress.MetDays, progress.GoalDays)
                        : null);
    }

    private static bool IsRussianCulture() =>
        string.Equals(CultureInfo.CurrentUICulture.TwoLetterISOLanguageName, "ru", StringComparison.OrdinalIgnoreCase);
}
