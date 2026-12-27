using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Hydration.Infrastructure.Persistence;

namespace FoodDiary.Modules.Hydration.Infrastructure.Tests;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class HydrationIntervalReadServiceIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task HourlyTotals_GroupRepeatedHourInOneLocalDayAndRespectOwnerAndBounds() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"water-fold-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"water-other-{Guid.NewGuid():N}@example.com", "hash");
        DateTime from = new(2026, 11, 1, 4, 0, 0, DateTimeKind.Utc);
        DateTime next = from.AddHours(25);
        context.AddRange(owner, other,
            HydrationEntry.Create(owner.Id, from.AddTicks(-10), 100),
            HydrationEntry.Create(owner.Id, from.AddHours(1), 150),
            HydrationEntry.Create(owner.Id, from.AddHours(2), 250),
            HydrationEntry.Create(owner.Id, from.AddHours(10), 350),
            HydrationEntry.Create(owner.Id, next.AddTicks(-10), 120),
            HydrationEntry.Create(owner.Id, next, 500),
            HydrationEntry.Create(other.Id, from.AddHours(2), 1000));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var reader = new HydrationIntervalReadService(context.HydrationEntries);

        IReadOnlyList<(DateOnly Date, int Hour, long TotalMl)> totals = await reader.GetHourlyTotalsAsync(
            owner.Id, from, next.AddTicks(-1), "America/New_York", CancellationToken.None);

        IReadOnlyList<(DateOnly Date, int Hour, long TotalMl)> partial = await reader.GetHourlyTotalsAsync(
            owner.Id, from.AddHours(1).AddTicks(1), from.AddHours(2), "America/New_York", CancellationToken.None);
        IReadOnlyList<(DateOnly Date, int Hour, long TotalMl)> none = await reader.GetHourlyTotalsAsync(
            owner.Id, from.AddHours(1).AddTicks(1), from.AddHours(1).AddTicks(9), "America/New_York", CancellationToken.None);
        var day = new DateOnly(2026, 11, 1);
        Assert.Multiple(
            () => Assert.Equal([(day, 1, 400L), (day, 9, 350L), (day, 23, 120L)], totals.OrderBy(row => row.Hour)),
            () => Assert.Equal((day, 1, 250L), Assert.Single(partial)),
            () => Assert.Empty(none),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

    [RequiresDockerFact]
    public async Task Read_UsesHalfOpenInstantsAndOwnerWithoutTracking() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"water-interval-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"water-other-{Guid.NewGuid():N}@example.com", "hash");
        DateTime start = new(2026, 3, 8, 5, 0, 0, DateTimeKind.Utc);
        DateTime end = start.AddHours(23);
        context.AddRange(owner, other,
            HydrationEntry.Create(owner.Id, start.AddTicks(-10), 100),
            HydrationEntry.Create(owner.Id, start, 250),
            HydrationEntry.Create(owner.Id, end.AddTicks(-10), 500),
            HydrationEntry.Create(owner.Id, end, 1000),
            HydrationEntry.Create(other.Id, start, 2000));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var reader = new HydrationIntervalReadService(context.HydrationEntries);

        await Assert.ThrowsAsync<ArgumentException>(() => reader.GetTotalAsync(owner.Id, end, start));
        await Assert.ThrowsAsync<ArgumentException>(() => reader.GetTotalAsync(owner.Id, DateTime.SpecifyKind(start, DateTimeKind.Unspecified), end));

        long total = await reader.GetTotalAsync(owner.Id, start, end);
        long empty = await reader.GetTotalAsync(owner.Id, end.AddDays(1), end.AddDays(2));
        long zeroDuration = await reader.GetTotalAsync(owner.Id, start, start);

        Assert.Multiple(
            () => Assert.Equal(750, total),
            () => Assert.Equal(0, empty),
            () => Assert.Equal(0, zeroDuration),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }

    [RequiresDockerFact]
    public async Task WaterByDay_GroupsShortAndSkippedDaysWithoutIncludingNextInterval() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"water-days-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"water-days-other-{Guid.NewGuid():N}@example.com", "hash");
        var day = new DateOnly(2026, 3, 8);
        var start = new DateTime(2026, 3, 8, 5, 0, 0, DateTimeKind.Utc);
        DateTime next = start.AddHours(23);
        DateTime end = next.AddDays(6);
        context.AddRange(owner, other,
            HydrationEntry.Create(owner.Id, start.AddTicks(-10), 100),
            HydrationEntry.Create(owner.Id, start, 250),
            HydrationEntry.Create(owner.Id, next.AddTicks(-10), 500),
            HydrationEntry.Create(owner.Id, next, 1000),
            HydrationEntry.Create(owner.Id, end.AddTicks(-10), 125),
            HydrationEntry.Create(owner.Id, end, 500),
            HydrationEntry.Create(other.Id, start, 2000));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var reader = new HydrationIntervalReadService(context.HydrationEntries);
        var week = new LocalDayIntervals(day, [start, .. Enumerable.Range(0, 7).Select(offset => next.AddDays(offset))]);
        IReadOnlyDictionary<DateOnly, long> totals = await reader.GetByDayAsync(owner.Id, week, CancellationToken.None);
        var skipped = new LocalDayIntervals(day, [start, next, next, next.AddDays(1)]);
        IReadOnlyDictionary<DateOnly, long> withGap = await reader.GetByDayAsync(owner.Id, skipped, CancellationToken.None);
        var single = new LocalDayIntervals(day, [start, next]);
        IReadOnlyDictionary<DateOnly, long> today = await reader.GetByDayAsync(owner.Id, single, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(3, totals.Count),
            () => Assert.Equal(750, totals[day]),
            () => Assert.Equal(1000, totals[day.AddDays(1)]),
            () => Assert.Equal(125, totals[day.AddDays(6)]),
            () => Assert.DoesNotContain(day.AddDays(1), withGap.Keys),
            () => Assert.Equal(1000, withGap[day.AddDays(2)]),
            () => Assert.Equal(totals[day], Assert.Single(today).Value),
            () => Assert.Empty(context.ChangeTracker.Entries()));
    }
}
