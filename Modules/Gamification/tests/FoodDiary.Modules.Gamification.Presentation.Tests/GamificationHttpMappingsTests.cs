using FoodDiary.Modules.Gamification.Presentation.Mappings;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Gamification.Application.Queries.GetGamification;

using FoodDiary.Modules.Gamification.Presentation.Responses;

namespace FoodDiary.Modules.Gamification.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class GamificationHttpMappingsTests {
    [Fact]
    public void ToQuery_MapsUserId() {
        var userId = Guid.NewGuid();

        GetGamificationQuery query = userId.ToQuery();

        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public void GamificationModel_ToHttpResponse_MapsAllFields() {
        var badges = new List<BadgeModel> {
            new("streak_7", "Streaks", 7, IsEarned: true),
            new("meals_100", "Meals", 100, IsEarned: false),
        };
        var model = new GamificationModel(5, 12, 85, 72, 1.0, badges) {
            WeeklyGoalProgress = new WeeklyCalorieGoalProgress(MetDays: 1, GoalDays: 1, Adherence: 1.0),
        };

        GamificationHttpResponse response = model.ToHttpResponse();

        Assert.Multiple(
            () => Assert.Equal(5, response.CurrentStreak),
            () => Assert.Equal(12, response.LongestStreak),
            () => Assert.Equal(85, response.TotalMealsLogged),
            () => Assert.Equal(72, response.HealthScore),
            () => Assert.Equal(1.0, response.WeeklyAdherence),
            () => Assert.Equal(new WeeklyCalorieGoalProgressHttpResponse(MetDays: 1, GoalDays: 1), response.WeeklyGoalProgress),
            () => Assert.Equal(2, response.Badges.Count),
            () => Assert.Equal("streak_7", response.Badges[0].Key),
            () => Assert.True(response.Badges[0].IsEarned),
            () => Assert.False(response.Badges[1].IsEarned));
    }

    [Fact]
    public void GamificationModel_ToHttpResponse_WithEmptyBadges() {
        var model = new GamificationModel(0, 0, 0, 0, 0, []);

        GamificationHttpResponse response = model.ToHttpResponse();

        Assert.Empty(response.Badges);
    }
}
