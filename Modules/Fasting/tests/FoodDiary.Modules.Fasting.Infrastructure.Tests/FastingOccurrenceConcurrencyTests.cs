using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Fasting.Infrastructure.Tests;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class FastingOccurrenceConcurrencyTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task StaleAdjustment_AfterRestoringTheOriginalDuration_CannotChangeTheTargetAsync() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("duration@example.test", "hash");
        var start = new DateTime(2030, 8, 19, 12, 0, 0, DateTimeKind.Utc);
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, start);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, start, 1, 36);
        db.AddRange(user, plan, occurrence);
        await db.SaveChangesAsync();

        await using FastingDbContext first = OpenWriter(db);
        await using FastingDbContext second = OpenWriter(db);
        FastingOccurrence current = await first.FastingOccurrences.SingleAsync();
        FastingOccurrence stale = await second.FastingOccurrences.SingleAsync();
        current.Extend(4);
        await first.SaveChangesAsync();
        current.Reduce(4);
        await first.SaveChangesAsync();
        Assert.Equal(current.TargetHours, stale.TargetHours);

        stale.Reduce(4);
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => second.SaveChangesAsync());
        FastingOccurrence actual = await db.FastingOccurrences.AsNoTracking().SingleAsync();
        Assert.Multiple(
            () => Assert.Equal(36, actual.TargetHours),
            () => Assert.Equal(2, actual.DurationRevision),
            () => Assert.Equal(FastingOccurrenceStatus.Active, actual.Status));
    }

    [RequiresDockerFact]
    public async Task ConcurrentSkips_CommitOnlyOneReplacementAsync() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("cyclic@example.test", "hash");
        var start = new DateTime(2030, 8, 19, 12, 0, 0, DateTimeKind.Utc);
        var plan = FastingPlan.CreateCyclic(user.Id, 1, 3, 16, 8, start.Date, start);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, start, 1, 24);
        db.AddRange(user, plan, occurrence);
        await db.SaveChangesAsync();

        await using FastingDbContext first = OpenWriter(db);
        await using FastingDbContext second = OpenWriter(db);
        DateTime now = start.AddHours(2);
        foreach (FastingDbContext writer in new[] { first, second }) {
            FastingOccurrence current = await writer.FastingOccurrences.SingleAsync();
            current.Skip(now);
            writer.FastingOccurrences.Add(FastingOccurrence.Create(
                plan.Id, user.Id, FastingOccurrenceKind.EatDay, now, 2, 8));
        }

        await first.SaveChangesAsync();
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => second.SaveChangesAsync());
        FastingOccurrence[] history = await db.FastingOccurrences.AsNoTracking().OrderBy(row => row.SequenceNumber).ToArrayAsync();
        Assert.Collection(history,
            old => Assert.Equal(FastingOccurrenceStatus.Skipped, old.Status),
            next => Assert.Equal(FastingOccurrenceStatus.Active, next.Status));
    }

    [RequiresDockerFact]
    public async Task SimultaneousCheckIns_OnlyWinningHistoryRowCommitsAsync() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("checkin@example.test", "hash");
        var start = new DateTime(2030, 8, 19, 12, 0, 0, DateTimeKind.Utc);
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, start);
        var session = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, start, 1, 36);
        db.AddRange(user, plan, session);
        await db.SaveChangesAsync();

        await using FastingDbContext first = OpenWriter(db);
        await using FastingDbContext second = OpenWriter(db);
        DateTime at = start.AddHours(2);
        foreach (FastingDbContext writer in new[] { first, second }) {
            FastingOccurrence current = await writer.FastingOccurrences.SingleAsync();
            current.UpdateCheckIn(3, 4, 5, [], "steady", at);
            writer.FastingCheckIns.Add(FastingCheckIn.Create(current.Id, user.Id, 3, 4, 5, [], "steady", at));
        }

        await first.SaveChangesAsync();
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(() => second.SaveChangesAsync());
        Assert.Equal(at, (await db.FastingCheckIns.AsNoTracking().SingleAsync()).CheckedInAtUtc);
    }

    private static FastingDbContext OpenWriter(FoodDiaryDbContext db) =>
        new(new DbContextOptionsBuilder<FastingDbContext>().UseNpgsql(db.Database.GetConnectionString()).Options);
}
