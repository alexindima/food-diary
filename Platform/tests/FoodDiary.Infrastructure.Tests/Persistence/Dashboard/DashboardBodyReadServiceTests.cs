using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Dashboard.Application.Abstractions.Models;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.ReadModel.Composition.Dashboard;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.Tests.Persistence.Dashboard;

[ExcludeFromCodeCoverage]
public sealed class DashboardBodyReadServiceTests {
    [Fact]
    public async Task GetBodyAsync_ProjectsBodyMetricsAndHydration() {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create($"dashboard-body-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);

        context.WeightEntries.AddRange(
            WeightEntry.Create(user.Id, UtcDate(2026, 5, 30), 80),
            WeightEntry.Create(user.Id, UtcDate(2026, 5, 31), 79),
            WeightEntry.Create(user.Id, UtcDate(2026, 6, 1), 78),
            WeightEntry.Create(user.Id, UtcDate(2026, 6, 2), 77));
        context.WaistEntries.AddRange(
            WaistEntry.Create(user.Id, UtcDate(2026, 5, 31), 90),
            WaistEntry.Create(user.Id, UtcDate(2026, 6, 1), 88),
            WaistEntry.Create(user.Id, UtcDate(2026, 6, 2), 87));
        context.HydrationEntries.AddRange(
            HydrationEntry.Create(user.Id, UtcInstant(2026, 6, 1, 8), 250),
            HydrationEntry.Create(user.Id, UtcInstant(2026, 6, 2, 9), 500),
            HydrationEntry.Create(user.Id, UtcInstant(2026, 6, 3, 9), 750));
        await context.SaveChangesAsync();

        var readService = new DashboardBodyReadService(context);

        DashboardBodyReadModel result = await readService.GetBodyAsync(
            user.Id,
            UtcDate(2026, 6, 1),
            UtcEndOfDay(2026, 6, 2),
            UtcDate(2026, 5, 31),
            trendQuantizationDays: 1,
            includeWeight: true,
            includeWaist: true,
            includeHydration: true,
            CancellationToken.None);

        Assert.Collection(
            result.LatestWeightEntries,
            latest => Assert.Equal(77, latest.WeightKg),
            previous => Assert.Equal(78, previous.WeightKg));
        Assert.Collection(
            result.LatestWaistEntries,
            latest => Assert.Equal(87, latest.CircumferenceCm),
            previous => Assert.Equal(88, previous.CircumferenceCm));
        Assert.Collection(
            result.WeightTrend,
            first => Assert.Equal(79, first.AverageWeightKg),
            second => Assert.Equal(78, second.AverageWeightKg));
        Assert.Collection(
            result.WaistTrend,
            first => Assert.Equal(90, first.AverageCircumferenceCm),
            second => Assert.Equal(88, second.AverageCircumferenceCm));
        Assert.Equal(750, result.HydrationTotalMl);
    }

    [Fact]
    public async Task GetBodyAsync_WithLocalDayUtcBoundaries_ExcludesAdjacentCalendarDays() {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create($"dashboard-body-time-zone-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        context.HydrationEntries.AddRange(
            HydrationEntry.Create(user.Id, UtcInstant(2026, 8, 4, 19), 1500),
            HydrationEntry.Create(user.Id, UtcInstant(2026, 8, 4, 20), 250),
            HydrationEntry.Create(user.Id, UtcInstant(2026, 8, 5, 19), 350),
            HydrationEntry.Create(user.Id, UtcInstant(2026, 8, 5, 20), 500));
        await context.SaveChangesAsync();

        var readService = new DashboardBodyReadService(context);

        DashboardBodyReadModel result = await readService.GetBodyAsync(
            user.Id,
            UtcInstant(2026, 8, 4, 20),
            UtcInstant(2026, 8, 5, 20).AddTicks(-1),
            UtcDate(2026, 8, 4),
            trendQuantizationDays: 1,
            includeWeight: false,
            includeWaist: false,
            includeHydration: true,
            CancellationToken.None);

        Assert.Equal(600, result.HydrationTotalMl);
    }

    [Fact]
    public async Task GetBodyAsync_WhenSectionsAreExcluded_ReturnsEmptyModel() {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create($"dashboard-body-empty-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        context.WeightEntries.Add(WeightEntry.Create(user.Id, UtcDate(2026, 6, 1), 78));
        context.WaistEntries.Add(WaistEntry.Create(user.Id, UtcDate(2026, 6, 1), 88));
        context.HydrationEntries.Add(HydrationEntry.Create(user.Id, UtcInstant(2026, 6, 1, 8), 250));
        await context.SaveChangesAsync();

        var readService = new DashboardBodyReadService(context);

        DashboardBodyReadModel result = await readService.GetBodyAsync(
            user.Id,
            UtcDate(2026, 6, 1),
            UtcDate(2026, 6, 1),
            UtcDate(2026, 6, 1),
            trendQuantizationDays: 1,
            includeWeight: false,
            includeWaist: false,
            includeHydration: false,
            CancellationToken.None);

        Assert.Empty(result.LatestWeightEntries);
        Assert.Empty(result.LatestWaistEntries);
        Assert.All(result.WeightTrend, point => Assert.Equal(0, point.AverageWeightKg));
        Assert.All(result.WaistTrend, point => Assert.Equal(0, point.AverageCircumferenceCm));
        Assert.Equal(0, result.HydrationTotalMl);
        Assert.Null(result.HydrationHistory);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(9)]
    [InlineData(10)]
    [InlineData(11)]
    [InlineData(12)]
    [InlineData(99)]
    [InlineData(100)]
    [InlineData(101)]
    [InlineData(102)]
    public async Task GetBodyAsync_HydrationHistory_IsBoundedOrderedAndScoped(int count) {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create($"hydration-history-{Guid.NewGuid():N}@example.com", "hash");
        var otherUser = User.Create($"hydration-history-other-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.AddRange(user, otherUser);
        DateTime start = UtcInstant(2026, 8, 4, 20);
        DateTime end = start.AddDays(1).AddTicks(-1);
        HydrationEntry[] entries = [.. Enumerable.Range(0, count)
            .Select(index => HydrationEntry.Create(user.Id, start.AddMinutes(index), 100 + index))];
        context.HydrationEntries.AddRange(entries);
        context.HydrationEntries.AddRange(
            HydrationEntry.Create(user.Id, start.AddTicks(-1), 500),
            HydrationEntry.Create(user.Id, end.AddTicks(1), 700),
            HydrationEntry.Create(otherUser.Id, end, 900));
        await context.SaveChangesAsync();

        DashboardBodyReadModel result = await new DashboardBodyReadService(context).GetBodyAsync(
            user.Id, start, end, start.Date, trendQuantizationDays: 1, includeWeight: false, includeWaist: false, includeHydration: true, cancellationToken: CancellationToken.None);

        Assert.NotNull(result.HydrationHistory);
        Assert.Multiple(
            () => Assert.Equal(entries.Sum(entry => entry.AmountMl), result.HydrationTotalMl),
            () => Assert.Equal(count > 100, result.HydrationHistory.HasMore),
            () => Assert.Equal(entries.Reverse().Take(100).Select(entry => entry.Id.Value), result.HydrationHistory.Entries.Select(entry => entry.Id)),
            () => Assert.Equal(entries.Reverse().Take(100).Select(entry => entry.Timestamp), result.HydrationHistory.Entries.Select(entry => entry.TimestampUtc)));
    }

    [Fact]
    public async Task GetBodyAsync_WithPartialFinalBucket_ClampsBucketEndToRangeEnd() {
        await using FoodDiaryDbContext context = CreateContext();
        var user = User.Create($"dashboard-body-partial-bucket-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        context.WeightEntries.AddRange(
            WeightEntry.Create(user.Id, UtcDate(2026, 6, 1), 80),
            WeightEntry.Create(user.Id, UtcDate(2026, 6, 5), 82));
        await context.SaveChangesAsync();
        var readService = new DashboardBodyReadService(context);

        DashboardBodyReadModel result = await readService.GetBodyAsync(
            user.Id,
            UtcDate(2026, 6, 5),
            UtcDate(2026, 6, 5),
            UtcDate(2026, 6, 1),
            trendQuantizationDays: 3,
            includeWeight: true,
            includeWaist: false,
            includeHydration: false,
            CancellationToken.None);

        Assert.Equal(2, result.WeightTrend.Count);
        Assert.Equal(UtcDate(2026, 6, 5), result.WeightTrend[1].DateTo);
    }

    private static FoodDiaryDbContext CreateContext() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N"))
            .Options;

        return new FoodDiaryDbContext(options);
    }

    private static DateTime UtcDate(int year, int month, int day) =>
        new(year, month, day, 0, 0, 0, DateTimeKind.Utc);

    private static DateTime UtcInstant(int year, int month, int day, int hour) =>
        new(year, month, day, hour, 0, 0, DateTimeKind.Utc);

    private static DateTime UtcEndOfDay(int year, int month, int day) =>
        UtcDate(year, month, day).AddDays(1).AddTicks(-1);
}
