using FoodDiary.Mediator;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Application.Commands.ReconcileAchievements;
using FoodDiary.Modules.Gamification.Application.Common;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Gamification.Application.Queries.GetGamification;
using FoodDiary.Modules.Gamification.Contracts.Commands.ReconcileAchievements;
using FoodDiary.Modules.Gamification.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Testing;

namespace FoodDiary.Modules.Gamification.Application.Tests;

public partial class GamificationFeatureTests {
    [Theory]
    [InlineData("America/New_York", -1, 1, 1)]
    [InlineData("Asia/Tbilisi", 0, 3, 2)]
    public async Task ProgressAndAwards_UseProfileDayEvenWhenDisplayDayDiffers(
        string displayZone, int displayDayOffset, int displayStreak, int dateReads) {
        const string profileZone = "America/New_York";
        var user = User.Create("achievement-calendars@example.test", "hash");
        using var cancellation = new CancellationTokenSource();
        CancellationToken token = cancellation.Token;
        IUserGamificationProfileReadService profiles = Substitute.For<IUserGamificationProfileReadService>();
        profiles.GetGamificationProfileAsync(user.Id, token, Arg.Any<DateOnly?>(), Arg.Any<DateOnly?>())
            .Returns(Result.Success(new UserGamificationProfileModel(default, TimeZoneId: profileZone)));

        // At 00:00 UTC it is April 5 in New York and April 6 in Tbilisi.
        DateTime nextProfileDay = Today.AddHours(4);
        IMealRepository meals = CreateMealRepository(totalMealCount: 14);
        DateTime[] profileDates = [Today.AddDays(-1), Today.AddDays(-4), Today.AddDays(-5)];
        meals.GetDistinctMealDatesAsync(user.Id, DateTime.UnixEpoch, nextProfileDay.AddTicks(-1), token,
            Arg.Is<TimeZoneInfo>(zone => zone.Id == profileZone)).Returns(profileDates);
        meals.GetDistinctMealDatesAsync(user.Id, DateTime.UnixEpoch, DateTime.MaxValue, token,
            Arg.Is<TimeZoneInfo>(zone => zone.Id == profileZone)).Returns([Today, .. profileDates]);
        meals.GetDistinctMealDatesAsync(user.Id, DateTime.UnixEpoch, Today.AddHours(20).AddTicks(-1), token,
            Arg.Is<TimeZoneInfo>(zone => zone.Id == "Asia/Tbilisi")).Returns([Today, Today.AddDays(-1), Today.AddDays(-2)]);
        IAchievementMetricReader metrics = Substitute.For<IAchievementMetricReader>();
        metrics.GetWaterDatesAsync(user.Id, Arg.Is<TimeZoneInfo>(zone => zone.Id == profileZone), token)
            .Returns([Today.AddDays(1), Today, Today.AddDays(-1), Today.AddDays(-4)]);
        metrics.GetCompletedAcademyArticleCountAsync(user.Id, token).Returns(4);
        metrics.GetRecipeCountAsync(user.Id, token).Returns(1);
        IAchievementBadgeReader badges = CreateBadgeReader();
        badges.GetBadgesAsync(user.Id, token).Returns([
            new BadgeModel("run", "streak", 7, IsEarned: false) { Metric = AchievementMetric.LongestStreak },
            new BadgeModel("meals", "habits", 20, IsEarned: false) { Metric = AchievementMetric.TotalMeals },
            new BadgeModel("read", "academy", 7, IsEarned: false) { Metric = AchievementMetric.TotalAcademyArticlesRead },
            new BadgeModel("days", "habits", 7, IsEarned: false) { Metric = AchievementMetric.TotalDiaryDays },
            new BadgeModel("water", "habits", 7, IsEarned: false) { Metric = AchievementMetric.TotalWaterDays },
            new BadgeModel("recipe", "habits", 7, IsEarned: false) { Metric = AchievementMetric.TotalRecipes },
        ]);
        GetGamificationQueryHandler display = CreateGamificationHandler(
            meals, CreateStatisticsReadService(), profiles, CreateCurrentUserAccessService(user), badges, metrics);

        GamificationModel model = ResultAssert.Success(await display.Handle(new GetGamificationQuery(user.Id.Value, displayZone), token));

        DateOnly displayDay = DateOnly.FromDateTime(Today).AddDays(displayDayOffset);
        Assert.Single(profiles.ReceivedCalls());
        await profiles.Received(1).GetGamificationProfileAsync(user.Id, token, displayDay.AddDays(-6), displayDay);
        await meals.Received(dateReads).GetDistinctMealDatesAsync(user.Id, DateTime.UnixEpoch, Arg.Any<DateTime>(), token, Arg.Any<TimeZoneInfo?>());
        await meals.Received(1).GetTotalMealCountAsync(user.Id, token);
        Assert.Equal(displayStreak, model.CurrentStreak);
        Assert.Equal([1, 14, 4, 3, 2, 1], model.Badges.Select(badge => badge.Progress));

        IAchievementAwardService awards = Substitute.For<IAchievementAwardService>();
        awards.EvaluateAndGrantAsync(user.Id, Arg.Any<AchievementMetricSnapshot>(), token, Today)
            .Returns(Task.FromResult<IReadOnlyList<BadgeModel>>([]));
        ISender reconcile = RequestTestSender.Create(new ReconcileAchievementsCommandHandler(
            CreateMealActivitySender(meals), metrics, awards, profiles, new StubDateTimeProvider()));

        DateTime? next = await reconcile.Send(new ReconcileAchievementsCommand(user.Id, Today), token);

        Assert.Equal(nextProfileDay, next);
        await awards.Received(1).EvaluateAndGrantAsync(user.Id, new AchievementMetricSnapshot(2, 14, 4, 3, 2, 1), token, Today);
    }
}
