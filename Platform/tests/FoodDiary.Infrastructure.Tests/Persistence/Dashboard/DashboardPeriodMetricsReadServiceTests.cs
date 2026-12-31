using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.Dashboard.Contracts.Models;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.Dashboard;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.Tests.Persistence.Dashboard;

[ExcludeFromCodeCoverage]
public sealed class DashboardPeriodMetricsReadServiceTests {
    [Theory]
    [InlineData(1)]
    [InlineData(366)]
    public async Task GetAsync_PreservesCalendarMeasurementsAndCountsOnlyRecordedDaysAndCompletedFasts(int days) {
        await using var context = new FoodDiaryDbContext(new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString("N")).Options);
        var owner = User.Create($"period-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(owner);
        DateTime current = new(2024, 2, 29, 0, 0, 0, DateTimeKind.Utc);
        DateTime previous = current.AddDays(-days);
        DateTime end = current.AddDays(days);
        var zone = TimeZoneInfo.FindSystemTimeZoneById("Asia/Kathmandu");
        DateTime midnight = current.AddMinutes(-345);
        context.WeightEntries.AddRange(
            WeightEntry.Create(owner.Id, previous.AddDays(-1), 82),
            WeightEntry.Create(owner.Id, previous, 80),
            WeightEntry.Create(owner.Id, end.AddDays(-1), 78),
            WeightEntry.Create(owner.Id, end, 76));
        context.WaistEntries.Add(WaistEntry.Create(owner.Id, current, 93));
        context.HydrationEntries.AddRange(
            HydrationEntry.Create(owner.Id, midnight.AddSeconds(-1), 100),
            HydrationEntry.Create(owner.Id, midnight, 200),
            HydrationEntry.Create(owner.Id, midnight.AddHours(23), 300),
            HydrationEntry.Create(owner.Id, midnight.AddDays(days), 400));
        var plan = FastingPlan.CreateIntermittent(owner.Id, FastingProtocol.Fast16Eat8, 16, 8, previous);
        var completed = FastingOccurrence.Create(plan.Id, owner.Id, FastingOccurrenceKind.FastingWindow, midnight.AddHours(-12), 1);
        completed.Complete(midnight);
        var interrupted = FastingOccurrence.Create(plan.Id, owner.Id, FastingOccurrenceKind.FastingWindow, midnight.AddHours(1), 2);
        interrupted.Interrupt(midnight.AddHours(4));
        context.FastingPlans.Add(plan);
        context.FastingOccurrences.AddRange(completed, interrupted);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var reader = new DashboardPeriodMetricsReadService(context);
        (DashboardPeriodMetricsModel currentMetrics, DashboardPeriodMetricsModel previousMetrics) = await reader.GetAsync(owner.Id, previous, current, end.AddDays(-1), zone,
            includeWeight: true, includeWaist: true, includeHydration: true, includeFasting: true, CancellationToken.None);
        Assert.Multiple(
            () => Assert.Equal(new DashboardPeriodMetricModel(78, 1), currentMetrics.Weight),
            () => Assert.Equal(new DashboardPeriodMetricModel(80, 1), previousMetrics.Weight),
            () => Assert.Equal(new DashboardPeriodMetricModel(93, 1), currentMetrics.Waist),
            () => Assert.Null(previousMetrics.Waist),
            () => Assert.Equal(new DashboardPeriodMetricModel(500, 1), currentMetrics.Hydration),
            () => Assert.Equal(new DashboardPeriodMetricModel(100, 1), previousMetrics.Hydration),
            () => Assert.Equal(new DashboardPeriodMetricModel(720, 1), currentMetrics.Fasting),
            () => Assert.Null(previousMetrics.Fasting),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }
}
