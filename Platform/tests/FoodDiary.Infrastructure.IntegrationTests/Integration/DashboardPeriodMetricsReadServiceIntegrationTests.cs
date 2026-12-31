using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.Dashboard;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class DashboardPeriodMetricsReadServiceIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task GetAsync_AggregatesBothPeriodsByClientDayAndRespectsSectionAccess() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"other-{Guid.NewGuid():N}@example.com", "hash");
        seed.Users.AddRange(client, other);
        DateTime previous = new(2026, 3, 6, 0, 0, 0, DateTimeKind.Utc);
        DateTime current = previous.AddDays(2);
        var zone = TimeZoneInfo.FindSystemTimeZoneById("America/New_York");
        // The spring transition moves local midnight from 05:00 UTC to 04:00 UTC.
        DateTime splitUtc = current.AddHours(5);
        DateTime endUtc = current.AddDays(2).AddHours(4);
        seed.WeightEntries.AddRange(
            WeightEntry.Create(client.Id, previous.AddDays(-1), 120),
            WeightEntry.Create(client.Id, previous, 80),
            WeightEntry.Create(client.Id, current, 77),
            WeightEntry.Create(client.Id, current.AddDays(1), 79),
            WeightEntry.Create(client.Id, current.AddDays(2), 110),
            WeightEntry.Create(other.Id, current, 90));
        seed.WaistEntries.AddRange(
            WaistEntry.Create(client.Id, current, 83),
            WaistEntry.Create(other.Id, previous, 84));
        seed.HydrationEntries.AddRange(Enumerable.Range(0, 101)
            .Select(index => HydrationEntry.Create(client.Id, splitUtc.AddMinutes(index), 10)));
        seed.HydrationEntries.AddRange(
            HydrationEntry.Create(client.Id, previous.AddHours(5).AddSeconds(-1), 800),
            HydrationEntry.Create(client.Id, splitUtc.AddSeconds(-1), 300),
            HydrationEntry.Create(client.Id, endUtc.AddDays(-1).AddSeconds(-1), 490),
            HydrationEntry.Create(client.Id, endUtc.AddDays(-1), 500),
            HydrationEntry.Create(client.Id, endUtc, 1000),
            HydrationEntry.Create(other.Id, splitUtc, 1000));
        var plan = FastingPlan.CreateIntermittent(client.Id, FastingProtocol.Fast16Eat8, 16, 8, previous);
        seed.FastingPlans.Add(plan);
        void AddSession(int sequence, DateTime end, int hours, FastingOccurrenceKind kind = FastingOccurrenceKind.FastingWindow) {
            var session = FastingOccurrence.Create(plan.Id, client.Id, kind, end.AddHours(-hours), sequence);
            session.Complete(end);
            seed.FastingOccurrences.Add(session);
        }
        AddSession(1, splitUtc.AddHours(-9), 12);
        AddSession(2, splitUtc, 8);
        AddSession(3, splitUtc.AddHours(5), 4, FastingOccurrenceKind.EatingWindow);
        AddSession(4, splitUtc.AddHours(15), 10);
        AddSession(5, splitUtc.AddHours(27), 12);
        AddSession(6, splitUtc.AddHours(41), 14, FastingOccurrenceKind.FastDay);
        AddSession(7, endUtc, 6);
        await seed.SaveChangesAsync();

        await using var capture = new NpgsqlCommandCapture(seed.Database.GetConnectionString()!);
        await using var worker = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(capture.DataSource).Options);
        var reader = new DashboardPeriodMetricsReadService(worker);
        (DashboardPeriodMetricsModel currentMetrics, DashboardPeriodMetricsModel previousMetrics) = await reader.GetAsync(client.Id, previous, current, current.AddDays(1), zone,
            includeWeight: true, includeWaist: true, includeHydration: true, includeFasting: true, CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal(new DashboardPeriodMetricModel(78, 2), currentMetrics.Weight),
            () => Assert.Equal(new DashboardPeriodMetricModel(80, 1), previousMetrics.Weight),
            () => Assert.Equal(new DashboardPeriodMetricModel(83, 1), currentMetrics.Waist),
            () => Assert.Null(previousMetrics.Waist),
            () => Assert.Equal(new DashboardPeriodMetricModel(1000, 2), currentMetrics.Hydration),
            () => Assert.Equal(new DashboardPeriodMetricModel(300, 1), previousMetrics.Hydration),
            () => Assert.Equal(new DashboardPeriodMetricModel(660, 4), currentMetrics.Fasting),
            () => Assert.Equal(new DashboardPeriodMetricModel(720, 1), previousMetrics.Fasting),
            () => Assert.Equal(4, capture.Commands.Count),
            () => Assert.All(capture.Commands, sql => Assert.Contains("GROUP BY", sql, StringComparison.Ordinal)),
            () => Assert.Empty(worker.ChangeTracker.Entries()));

        capture.Commands.Clear();
        (DashboardPeriodMetricsModel currentRestricted, DashboardPeriodMetricsModel previousRestricted) = await reader.GetAsync(client.Id, previous, current, current.AddDays(1), zone,
            includeWeight: false, includeWaist: true, includeHydration: false, includeFasting: false, CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal(new DashboardPeriodMetricsModel(Weight: null, Waist: currentMetrics.Waist, Hydration: null, Fasting: null), currentRestricted),
            () => Assert.Equal(new DashboardPeriodMetricsModel(Weight: null, Waist: null, Hydration: null, Fasting: null), previousRestricted),
            () => Assert.Single(capture.Commands));
    }
}
