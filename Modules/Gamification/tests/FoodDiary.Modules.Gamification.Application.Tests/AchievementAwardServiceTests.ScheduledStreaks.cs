using FoodDiary.Mediator;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Application.Commands.ReconcileAchievements;
using FoodDiary.Modules.Gamification.Application.Services;
using FoodDiary.Modules.Gamification.Contracts.Commands.ReconcileAchievements;
using FoodDiary.Modules.Gamification.Domain.Contracts.Enums;
using FoodDiary.Modules.Gamification.Domain.Entities.Achievements;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadDistinctMealDates;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadTotalMealCount;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Testing;

namespace FoodDiary.Modules.Gamification.Application.Tests;

public sealed partial class AchievementAwardServiceTests {
    [Theory]
    [InlineData("UTC", 0, 0)]
    [InlineData("Asia/Kathmandu", -345, -345)]
    [InlineData("America/New_York", 300, 240)]
    public async Task ScheduledStreaks_DelayedAndPunctualWorkersGrantAtTheSameLocalThresholds(
        string zone, int march8UtcMinutes, int march9UtcMinutes) {
        DateTime occurred = new(2026, 3, 7, 12, 0, 0, DateTimeKind.Utc);
        DateTime thirdDay = occurred.Date.AddDays(1).AddMinutes(march8UtcMinutes);
        DateTime fourthDay = occurred.Date.AddDays(2).AddMinutes(march9UtcMinutes);

        foreach (bool delayed in new[] { false, true }) {
            var store = new InMemoryUserAchievementStore();
            var userId = UserId.New();
            TimeProvider clock = Substitute.For<TimeProvider>();
            ISender handler = CreateScheduledHandler(userId, zone, store, clock);
            DateTime due = occurred;
            if (!delayed) {
                clock.GetUtcNow().Returns(new DateTimeOffset(occurred));
                DateTime? next = await handler.Send(new ReconcileAchievementsCommand(userId, occurred));
                Assert.Equal(thirdDay, next);
                Assert.DoesNotContain(store.Achievements, grant => string.Equals(grant.AchievementKey, "streak_3", StringComparison.Ordinal));
                clock.GetUtcNow().Returns(new DateTimeOffset(thirdDay));
                next = await handler.Send(new ReconcileAchievementsCommand(userId, thirdDay));
                Assert.Equal(fourthDay, next);
                clock.GetUtcNow().Returns(new DateTimeOffset(fourthDay));
                next = await handler.Send(new ReconcileAchievementsCommand(userId, fourthDay));
                Assert.NotNull(next);
                due = next.Value;
            }

            // A later, longer run must not move either first crossing.
            clock.GetUtcNow().Returns(new DateTimeOffset(occurred.AddDays(8)));
            Assert.Null(await handler.Send(new ReconcileAchievementsCommand(userId, due)));
            await handler.Send(new ReconcileAchievementsCommand(userId, occurred.AddDays(8)));
            var earned = store.Achievements.ToDictionary(
                grant => grant.AchievementKey, grant => grant.EarnedAtUtc, StringComparer.Ordinal);
            Assert.Multiple(
                () => Assert.Equal(occurred, earned["streak_2"]),
                () => Assert.Equal(thirdDay, earned["streak_3"]),
                () => Assert.Equal(fourthDay, earned["streak_4"]),
                () => Assert.Equal(thirdDay, earned["diary_3"]),
                () => Assert.Equal(fourthDay, earned["water_2"]),
                () => Assert.Equal(occurred, earned["meals"]),
                () => Assert.Equal(occurred, earned["article"]));
        }
    }

    private static ISender CreateScheduledHandler(
        UserId userId, string zone, IUserAchievementStore store, TimeProvider clock) {
        ISender activity = Substitute.For<ISender>();
        int[] localDays = [15, 14, 13, 12, 11, 9, 8, 7, 6];
        activity.Send(Arg.Any<ReadDistinctMealDatesQuery>(), Arg.Any<CancellationToken>())
            .Returns(localDays.Select(day => new DateTime(2026, 3, day)).ToArray());
        activity.Send(Arg.Any<ReadTotalMealCountQuery>(), Arg.Any<CancellationToken>()).Returns(9);
        IAchievementMetricReader metrics = Substitute.For<IAchievementMetricReader>();
        metrics.GetCompletedAcademyArticleCountAsync(userId, Arg.Any<CancellationToken>()).Returns(1);
        metrics.GetWaterDatesAsync(userId, Arg.Any<TimeZoneInfo>(), Arg.Any<CancellationToken>())
            .Returns([new DateTime(2026, 3, 9), new DateTime(2026, 3, 1)]);
        IUserGamificationProfileReadService profiles = Substitute.For<IUserGamificationProfileReadService>();
        profiles.GetGamificationProfileAsync(userId, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserGamificationProfileModel(default, TimeZoneId: zone)));
        IAchievementDefinitionStore definitions = Substitute.For<IAchievementDefinitionStore>();
        definitions.GetAllAsync(Arg.Any<CancellationToken>()).Returns([
            Definition("streak_2", AchievementMetric.LongestStreak, 2),
            Definition("streak_3", AchievementMetric.LongestStreak, 3),
            Definition("streak_4", AchievementMetric.LongestStreak, 4),
            Definition("diary_3", AchievementMetric.TotalDiaryDays, 3),
            Definition("water_2", AchievementMetric.TotalWaterDays, 2),
            Definition("meals", AchievementMetric.TotalMeals, 9),
            Definition("article", AchievementMetric.TotalAcademyArticlesRead, 1),
        ]);
        var awards = new AchievementAwardService(store, definitions, clock);
        return RequestTestSender.Create(new ReconcileAchievementsCommandHandler(activity, metrics, awards, profiles, clock));

        static AchievementDefinition Definition(string key, AchievementMetric metric, int threshold) =>
            AchievementDefinition.Create(key, "activity", metric, threshold, key, key, key, key, "star", threshold);
    }
}
