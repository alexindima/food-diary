using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadTotalMealCount;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Contracts.Queries.ReadDistinctMealDates;
using FoodDiary.Modules.Gamification.Contracts.Commands.ReconcileAchievements;
using FoodDiary.Modules.Gamification.Application.Commands.ReconcileAchievements;
using FoodDiary.Testing;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Application.Common;
using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Gamification.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class ReconcileAchievementsCommandHandlerTests {
    [Fact]
    public async Task MissingProfile_CompletesWithoutReadingMetricsOrGrantingBadges() {
        var userId = UserId.New();
        ISender activity = Substitute.For<ISender>();
        IAchievementMetricReader metrics = Substitute.For<IAchievementMetricReader>();
        IAchievementAwardService awards = Substitute.For<IAchievementAwardService>();
        IUserGamificationProfileReadService profiles = Substitute.For<IUserGamificationProfileReadService>();
        profiles.GetGamificationProfileAsync(userId, Arg.Any<CancellationToken>())
            .Returns(Result.Failure<UserGamificationProfileModel>(new Error("Profile.Missing", "Account retired.")));
        var clock = new StubTimeProvider();
        ISender handler = RequestTestSender.Create(new ReconcileAchievementsCommandHandler(activity, metrics, awards, profiles, clock));

        DateTime? next = await handler.Send(new ReconcileAchievementsCommand(userId, clock.GetUtcNow().UtcDateTime));

        Assert.Multiple(
            () => Assert.Null(next),
            () => Assert.Empty(activity.ReceivedCalls()),
            () => Assert.Empty(metrics.ReceivedCalls()),
            () => Assert.Empty(awards.ReceivedCalls()));
    }

    [Theory]
    [InlineData("Asia/Tbilisi", "Asia/Tbilisi", 20, 0)]
    [InlineData("Asia/Kathmandu", "Asia/Kathmandu", 18, 15)]
    [InlineData(null, "UTC", 24, 0)]
    [InlineData("obsolete/zone", "UTC", 24, 0)]
    public async Task ReconcileAsync_UsesCompleteHistoryAndEvaluatesAwards(
        string? configured, string expectedZone, int hour, int minute) {
        var userId = UserId.New();
        ISender activity = Substitute.For<ISender>();
        activity.Send(Arg.Is<ReadDistinctMealDatesQuery>(q => q.UserId == userId && q.DateFrom == DateTime.UnixEpoch), Arg.Any<CancellationToken>())
            .Returns([new DateTime(2026, 8, 14), new DateTime(2026, 8, 11), new DateTime(2026, 8, 10), new DateTime(2026, 8, 9), new DateTime(2026, 8, 8)]);
        activity.Send(Arg.Is<ReadTotalMealCountQuery>(q => q.UserId == userId), Arg.Any<CancellationToken>()).Returns(10);
        IAchievementMetricReader metricReader = Substitute.For<IAchievementMetricReader>();
        metricReader.GetCompletedAcademyArticleCountAsync(userId, Arg.Any<CancellationToken>()).Returns(4);
        metricReader.GetRecipeCountAsync(userId, Arg.Any<CancellationToken>()).Returns(1);
        metricReader.GetWaterDatesAsync(userId, Arg.Is<TimeZoneInfo>(z => z.Id == expectedZone), Arg.Any<CancellationToken>())
            .Returns([new DateTime(2026, 8, 13), new DateTime(2026, 8, 10), new DateTime(2026, 8, 5)]);
        IAchievementAwardService awards = Substitute.For<IAchievementAwardService>();
        awards.EvaluateAndGrantAsync(userId, Arg.Any<AchievementMetricSnapshot>(), Arg.Any<CancellationToken>(), Arg.Any<DateTime?>())
            .Returns(Task.FromResult<IReadOnlyList<BadgeModel>>([]));
        IUserGamificationProfileReadService profiles = Substitute.For<IUserGamificationProfileReadService>();
        profiles.GetGamificationProfileAsync(userId, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserGamificationProfileModel(default, TimeZoneId: configured)));
        ISender handler = RequestTestSender.Create(new ReconcileAchievementsCommandHandler(
            activity, metricReader, awards, profiles, new StubTimeProvider()));

        DateTime occurredAtUtc = new(2026, 8, 10, 11, 30, 0, DateTimeKind.Utc);
        DateTime? nextEvaluation = await handler.Send(new ReconcileAchievementsCommand(userId, occurredAtUtc));

        Assert.Equal(occurredAtUtc.Date.AddHours(hour).AddMinutes(minute), nextEvaluation);
        await activity.Received(1).Send(Arg.Is<ReadDistinctMealDatesQuery>(query =>
            query.TimeZone != null && query.TimeZone.Id == expectedZone && query.DateTo == DateTime.MaxValue), Arg.Any<CancellationToken>());
        await awards.Received(1).EvaluateAndGrantAsync(
            userId,
            new AchievementMetricSnapshot(3, 10, 4, 3, 2, 1),
            Arg.Any<CancellationToken>(),
            occurredAtUtc);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(2026, 8, 10, 12, 0, 0, TimeSpan.Zero);
    }
}
