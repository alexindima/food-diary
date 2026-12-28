using FoodDiary.Modules.Fasting.Application.Queries.GetFastingStats;
using FoodDiary.Modules.Fasting.Application.Services;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Fasting.Application.Tests;

public partial class FastingFeatureTests {
    [Fact]
    public async Task GetFastingStats_WithEarlyCompletion_DoesNotCountTargetOrStreak() {
        var userId = UserId.New();
        var repository = new InMemoryFastingOccurrenceRepository();
        var occurrence = FastingOccurrence.Create(
            FastingPlanId.New(), userId, FastingOccurrenceKind.FastDay, FixedNow.AddMinutes(-2), 1, 16);
        occurrence.Complete(FixedNow);
        repository.StoredOccurrences.Add(occurrence);
        var handler = new GetFastingStatsQueryHandler(
            Analytics(repository, new InMemoryFastingCheckInRepository()),
            CreateCurrentUserAccessService(userId), new FixedDateTimeProvider());

        Result<FastingStatsModel> result = await handler.Handle(new GetFastingStatsQuery(userId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(0, result.Value.TotalCompleted);
        Assert.Equal(0, result.Value.CurrentStreak);
        Assert.Equal(1, result.Value.EndedFastCountLast30Days);
        Assert.Equal(0, result.Value.CompletionRateLast30Days);
    }

    [Fact]
    public async Task FirstCheckInAndOlderFast_DoNotSupplyADenominatorForRecentRatesAsync() {
        var owner = UserId.New();
        var rows = new InMemoryFastingOccurrenceRepository();
        var older = FastingOccurrence.Create(FastingPlanId.New(), owner, FastingOccurrenceKind.FastDay, FixedNow.AddDays(-40), 1, 16);
        older.Complete(older.StartedAtUtc.AddHours(16));
        var active = FastingOccurrence.Create(FastingPlanId.New(), owner, FastingOccurrenceKind.FastDay, FixedNow.AddHours(-1), 1, 16);
        active.UpdateCheckIn(5, 1, 1, [], checkInNotes: null, FixedNow);
        rows.StoredOccurrences.AddRange([older, active]);
        FastingAnalyticsService service = Analytics(rows, new InMemoryFastingCheckInRepository());

        (FastingStatsModel stats, _) = await service.GetStatsAsync(owner, FixedNow, CancellationToken.None);

        Assert.Equal(FixedNow, stats.LastCheckInAtUtc);
        Assert.Equal(1, stats.TotalCompleted);
        Assert.Equal(0, stats.EndedFastCountLast30Days);
    }

    [Theory]
    [InlineData(new int[] { 0, 0, 1, 2 }, 3)]
    [InlineData(new int[] { 1, 1, 2, 3 }, 3)]
    [InlineData(new int[] { 0, 1, 1, 2 }, 3)]
    [InlineData(new int[] { 0, 0, 2 }, 1)]
    [InlineData(new int[] { 0, 2 }, 1)]
    [InlineData(new int[] { 1, 3 }, 1)]
    [InlineData(new int[] { 0, 1, 3 }, 2)]
    [InlineData(new int[] { 2, 2, 3 }, 0)]
    [InlineData(new int[] { 0, 0 }, 1)]
    public async Task GetFastingStats_WithMultipleSessionsPerDay_CountsConsecutiveDistinctDays(
        int[] daysAgo, int expectedStreak) {
        var userId = UserId.New();
        var repository = new InMemoryFastingOccurrenceRepository();
        var sessionsPerDay = new Dictionary<int, int>();
        foreach (int day in daysAgo) {
            int sessionIndex = sessionsPerDay.GetValueOrDefault(day);
            sessionsPerDay[day] = sessionIndex + 1;
            DateTime started = FixedNow.Date.AddDays(-day).AddHours(2 + (sessionIndex * 3));
            var occurrence = FastingOccurrence.Create(
                FastingPlanId.New(), userId, FastingOccurrenceKind.FastDay, started, 1, 2);
            occurrence.Complete(started.AddHours(2));
            repository.StoredOccurrences.Add(occurrence);
        }
        var handler = new GetFastingStatsQueryHandler(
            Analytics(repository, new InMemoryFastingCheckInRepository()),
            CreateCurrentUserAccessService(userId), new FixedDateTimeProvider());

        Result<FastingStatsModel> result = await handler.Handle(
            new GetFastingStatsQuery(userId.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(expectedStreak, result.Value.CurrentStreak),
            () => Assert.Equal(daysAgo.Length, result.Value.TotalCompleted),
            () => Assert.Equal(2, result.Value.AverageDurationHours),
            () => Assert.Equal(100, result.Value.CompletionRateLast30Days));
    }
    [Fact]
    public async Task Week_UsesLocalStartDaysAndCountsOnlyEndedFastsBeyondTheFirstPageAsync() {
        var owner = UserId.New();
        var rows = new InMemoryFastingOccurrenceRepository();
        var checkIns = new InMemoryFastingCheckInRepository();
        DateTime midnight = FixedNow.Date.AddHours(-9);
        for (int i = 0; i < 12; i++) {
            DateTime start = midnight.AddHours(i);
            var row = FastingOccurrence.Create(FastingPlanId.New(), owner, FastingOccurrenceKind.FastDay, start, 1, 1);
            row.UpdateCheckIn(3, 3, 3, [], checkInNotes: null, start.AddMinutes(5));
            row.Complete(start.AddHours(1));
            rows.StoredOccurrences.Add(row);
        }

        var interrupted = FastingOccurrence.Create(FastingPlanId.New(), owner, FastingOccurrenceKind.FastDay, midnight.AddHours(12), 1, 6);
        interrupted.Interrupt(midnight.AddHours(14));
        var skipped = FastingOccurrence.Create(FastingPlanId.New(), owner, FastingOccurrenceKind.FastDay, midnight.AddHours(14), 1, 1);
        skipped.Skip(midnight.AddHours(15));
        var eating = FastingOccurrence.Create(FastingPlanId.New(), owner, FastingOccurrenceKind.EatDay, midnight.AddHours(15), 1, 1);
        eating.Complete(midnight.AddHours(16));
        var postponed = FastingOccurrence.Create(FastingPlanId.New(), owner, FastingOccurrenceKind.FastDay, midnight.AddHours(16), 1, 1);
        postponed.Postpone(midnight.AddHours(17), midnight.AddDays(1));
        var active = FastingOccurrence.Create(FastingPlanId.New(), owner, FastingOccurrenceKind.FastDay, midnight.AddHours(17), 1, 1);
        rows.StoredOccurrences.AddRange([interrupted, skipped, eating, postponed, active]);

        FastingAnalyticsService service = Analytics(rows, checkIns, TimeZoneInfo.FindSystemTimeZoneById("Asia/Tokyo"));
        (FastingStatsModel stats, IReadOnlyList<FastingDayModel> week) = await service.GetStatsAsync(owner, FixedNow, CancellationToken.None);

        Assert.Equal(7, week.Count);
        Assert.Equal(new FastingDayModel(new DateOnly(2026, 4, 6), 14, 13, 12, 12), week[0]);
        Assert.All(week.Skip(1), day => Assert.Equal(0, day.SessionCount));
        Assert.Equal(1, stats.CurrentStreak);
        Assert.Equal(12, stats.TotalCompleted);
        Assert.Equal(13, stats.EndedFastCountLast30Days);
        Assert.Equal(92.3, stats.CheckInRateLast30Days);
        Assert.Equal(92.3, stats.CompletionRateLast30Days);
    }

    [Fact]
    public async Task Stats_CutsOffAtLocalMidnightTwentyNineDaysAgoAcrossDstAsync() {
        var owner = UserId.New();
        var rows = new InMemoryFastingOccurrenceRepository();
        var boundary = new DateTime(2026, 3, 8, 5, 0, 0, DateTimeKind.Utc);
        var before = FastingOccurrence.Create(FastingPlanId.New(), owner, FastingOccurrenceKind.FastDay, boundary.AddMinutes(-1), 1, 2);
        before.Interrupt(boundary);
        var inside = FastingOccurrence.Create(FastingPlanId.New(), owner, FastingOccurrenceKind.FastDay, boundary, 1, 2);
        inside.Complete(boundary.AddHours(2));
        rows.StoredOccurrences.AddRange([before, inside]);
        FastingAnalyticsService service = Analytics(rows, new InMemoryFastingCheckInRepository(), TimeZoneInfo.FindSystemTimeZoneById("America/New_York"));

        (FastingStatsModel stats, _) = await service.GetStatsAsync(owner, FixedNow, CancellationToken.None);

        Assert.Equal(100, stats.CompletionRateLast30Days);
        Assert.Equal(1, stats.EndedFastCountLast30Days);
        Assert.Equal(2, stats.AverageDurationHours);
    }
}
