using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Exercises.Domain.Entities.Tracking;
using FoodDiary.Modules.Exercises.Domain.Enums;
using FoodDiary.Modules.Exercises.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Models;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.ReadModel.Composition.Dashboard;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class DashboardBodyReadServiceIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerTheory]
    [InlineData(0)]
    [InlineData(10)]
    [InlineData(11)]
    [InlineData(12)]
    [InlineData(99)]
    [InlineData(100)]
    [InlineData(101)]
    [InlineData(102)]
    public async Task GetBodyAsync_BoundsHydrationHistoryInPostgres(int count) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"dashboard-water-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        DateTime start = UtcDate(2026, 8, 27, 20);
        HydrationEntry[] entries = [.. Enumerable.Range(0, count)
            .Select(index => HydrationEntry.Create(user.Id, start.AddMinutes(index), 150))];
        context.HydrationEntries.AddRange(entries);
        context.HydrationEntries.Add(HydrationEntry.Create(user.Id, start.AddDays(1), 1000));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        DashboardBodyReadModel result = await new DashboardBodyReadService(context).GetBodyAsync(
            user.Id, start, start.AddDays(1).AddMilliseconds(-1), start.Date, trendQuantizationDays: 1, includeWeight: false, includeWaist: false, includeHydration: true, cancellationToken: CancellationToken.None);

        Assert.NotNull(result.HydrationHistory);
        Assert.Multiple(
            () => Assert.Equal(count * 150, result.HydrationTotalMl),
            () => Assert.Equal(count > 100, result.HydrationHistory.HasMore),
            () => Assert.Equal(entries.Reverse().Take(100).Select(entry => entry.Id.Value), result.HydrationHistory.Entries.Select(entry => entry.Id)),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

    [RequiresDockerFact]
    public async Task GetBodyAsync_CombinesLatestAndTrendQueriesOnPostgres() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"dashboard-body-{Guid.NewGuid():N}@example.com", "hash");
        var otherUser = User.Create($"dashboard-body-other-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.AddRange(user, otherUser);
        context.WeightEntries.AddRange(
            WeightEntry.Create(user.Id, UtcDate(2026, 8, 26), 80),
            WeightEntry.Create(user.Id, UtcDate(2026, 8, 27), 79),
            WeightEntry.Create(user.Id, UtcDate(2026, 8, 28), 78));
        context.WaistEntries.AddRange(
            WaistEntry.Create(user.Id, UtcDate(2026, 8, 26), 90),
            WaistEntry.Create(user.Id, UtcDate(2026, 8, 28), 88));
        context.WeightEntries.Add(WeightEntry.Create(otherUser.Id, UtcDate(2026, 8, 28), 150));
        context.WaistEntries.Add(WaistEntry.Create(otherUser.Id, UtcDate(2026, 8, 28), 120));
        context.HydrationEntries.AddRange(
            HydrationEntry.Create(user.Id, UtcDate(2026, 8, 28), 250),
            HydrationEntry.Create(user.Id, UtcDate(2026, 8, 28, 23, 59, 59), 300),
            HydrationEntry.Create(user.Id, UtcDate(2026, 8, 29), 400),
            HydrationEntry.Create(otherUser.Id, UtcDate(2026, 8, 28), 1000));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var service = new DashboardBodyReadService(context);

        DashboardBodyReadModel result = await service.GetBodyAsync(
            user.Id,
            UtcDate(2026, 8, 28),
            UtcDate(2026, 8, 28, 23, 59, 59),
            UtcDate(2026, 8, 26),
            trendQuantizationDays: 1,
            includeWeight: true,
            includeWaist: true,
            includeHydration: true,
            CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(2, result.LatestWeightEntries.Count),
            () => Assert.Equal(2, result.LatestWaistEntries.Count),
            () => Assert.Equal(3, result.WeightTrend.Count),
            () => Assert.Equal(3, result.WaistTrend.Count),
            () => Assert.Equal(new double[] { 78, 79 }, result.LatestWeightEntries.Select(entry => entry.WeightKg)),
            () => Assert.Equal(new double[] { 88, 90 }, result.LatestWaistEntries.Select(entry => entry.CircumferenceCm)),
            () => Assert.Equal(new double[] { 80, 79, 78 }, result.WeightTrend.Select(entry => entry.AverageWeightKg)),
            () => Assert.Equal(new double[] { 90, 0, 88 }, result.WaistTrend.Select(entry => entry.AverageCircumferenceCm)),
            () => Assert.Equal(550, result.HydrationTotalMl),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

    [RequiresDockerTheory]
    [InlineData(0, true)]
    [InlineData(0, false)]
    [InlineData(3, true)]
    [InlineData(3, false)]
    public async Task GetBodyAsync_UsesOneWeightAndOneExerciseQueryForDashboardAndAnalysis(int periodOffset, bool hasSamples) {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"analysis-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"other-{Guid.NewGuid():N}@example.com", "hash");
        DateTime day = UtcDate(2026, 8, 28);
        DateTime start = day.AddDays(-28);
        seed.Users.AddRange(user, other);
        seed.WeightEntries.AddRange(
            WeightEntry.Create(user.Id, start.AddDays(-3), 85),
            WeightEntry.Create(user.Id, day.AddDays(1), 74),
            WeightEntry.Create(user.Id, day.AddDays(2), 73),
            WeightEntry.Create(other.Id, day, 130));
        if (hasSamples) {
            seed.WeightEntries.AddRange(
                WeightEntry.Create(user.Id, start, 80),
                WeightEntry.Create(user.Id, day.AddDays(-7), 78),
                WeightEntry.Create(user.Id, day, 76));
        }
        seed.ExerciseEntries.AddRange(
            ExerciseEntry.Create(user.Id, start.AddDays(-1), ExerciseType.Cardio, 30, 300),
            ExerciseEntry.Create(user.Id, start, ExerciseType.Cardio, 30, 130),
            ExerciseEntry.Create(user.Id, day, ExerciseType.Cycling, 30, 200),
            ExerciseEntry.Create(user.Id, day.AddDays(1), ExerciseType.Cardio, 30, 300),
            ExerciseEntry.Create(other.Id, day, ExerciseType.Cardio, 30, 300));
        await seed.SaveChangesAsync();

        await using var capture = new NpgsqlCommandCapture(seed.Database.GetConnectionString()!);
        await using var worker = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(capture.DataSource).Options);
        var calendar = new DashboardCalendarRange(day, day.AddDays(periodOffset), day.AddDays(-2), TimeZoneInfo.Utc) {
            AnalysisDateFrom = start,
        };
        DashboardBodyReadModel body = await new DashboardBodyReadService(worker).GetBodyAsync(
            user.Id, day, calendar.DateTo, calendar.TrendDateFrom, 1,
            includeWeight: true, includeWaist: false, includeHydration: false, calendar: calendar);
        Assert.Single(capture.Commands);
        Assert.NotNull(body.AnalysisWeights);
        double[] expected = hasSamples ? [80, 78, 76] : [85];
        Assert.Equal(expected, body.AnalysisWeights.Select(sample => sample.WeightKg));
        Assert.Equal(periodOffset > 0 ? 73 : expected[^1], body.LatestWeightEntries[0].WeightKg);
        Assert.Equal(3, body.WeightTrend.Count);
        Assert.Equal(hasSamples ? 76 : 0, body.WeightTrend[^1].AverageWeightKg);

        capture.Commands.Clear();
        var exercises = new ExerciseEntryRepository(worker.ExerciseEntries);
        (double daily, double period) = await exercises.GetCalorieTotalsAsync(user.Id, start, day);
        Assert.Equal(200, daily);
        Assert.Equal(330, period);
        string sql = Assert.Single(capture.Commands);
        Assert.DoesNotContain("Notes", sql, StringComparison.Ordinal);
        Assert.DoesNotContain("Name", sql, StringComparison.Ordinal);
        Assert.Equal((0d, 0d), await exercises.GetCalorieTotalsAsync(user.Id, day.AddDays(5), day.AddDays(6)));
        Assert.Empty(worker.ChangeTracker.Entries());
    }

    private static DateTime UtcDate(int year, int month, int day, int hour = 0, int minute = 0, int second = 0) =>
        new(year, month, day, hour, minute, second, DateTimeKind.Utc);
}
