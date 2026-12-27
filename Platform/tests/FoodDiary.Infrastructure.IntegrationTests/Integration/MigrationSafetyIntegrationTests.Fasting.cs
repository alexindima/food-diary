using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Fasting.Application.Commands.StartFasting;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class MigrationSafetyIntegrationTests {
    [RequiresDockerFact]
    public async Task FastingUpgrade_PreservesHistoryAndPrefersTheLatestRunningWindowPerUserAsync() {
        const string previous = "20261212160100_FenceRecognitionClaims";
        const string migration = "20261213010000_EnforceSingleActiveFastingPlan";
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(previous);
        var owner = User.Create("fasting@example.test", "hash");
        var other = User.Create("other@example.test", "hash");
        var start = new DateTime(2026, 10, 1, 8, 0, 0, DateTimeKind.Utc);
        FastingPlan Plan(User user, int day) =>
            FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, start.AddDays(day));
        FastingPlan older = Plan(owner, 0);
        FastingPlan winner = Plan(owner, 2);
        FastingPlan idle = Plan(owner, 3);
        FastingPlan independent = Plan(other, 0);
        var history = FastingOccurrence.Create(older.Id, owner.Id, FastingOccurrenceKind.FastingWindow, start, 1, 16);
        history.Complete(start.AddHours(16));
        var active = FastingOccurrence.Create(older.Id, owner.Id, FastingOccurrenceKind.FastingWindow, start.AddDays(1), 2, 16);
        var current = FastingOccurrence.Create(winner.Id, owner.Id, FastingOccurrenceKind.FastingWindow, start.AddDays(2), 1, 16);
        var scheduled = FastingOccurrence.Schedule(idle.Id, owner.Id, FastingOccurrenceKind.FastingWindow, start.AddDays(4), 1, 16);
        await InitialBaselineUserFixture.InsertAccountsAsync(context, owner, other);
        context.AddRange(older, winner, idle, independent);
        await context.SaveChangesAsync();
        await SeedLegacyOccurrencesAsync(context, history, active, current, scheduled);
        context.ChangeTracker.Clear();

        await migrator.MigrateAsync(migration);

        Dictionary<FastingPlanId, FastingPlan> plans = await context.FastingPlans.AsNoTracking().ToDictionaryAsync(p => p.Id);
        Assert.Equal(4, plans.Count);
        Assert.Equal(FastingPlanStatus.Active, plans[winner.Id].Status);
        Assert.Equal(FastingPlanStatus.Active, plans[independent.Id].Status);
        Assert.Equal(FastingPlanStatus.Stopped, plans[older.Id].Status);
        Assert.NotNull(plans[older.Id].StoppedAtUtc);
        Assert.Equal(FastingPlanStatus.Stopped, plans[idle.Id].Status);
        var occurrences = await context.FastingOccurrences.AsNoTracking()
            .Select(o => new { o.Id, o.Status, o.EndedAtUtc })
            .ToDictionaryAsync(o => o.Id);
        Assert.Equal(4, occurrences.Count);
        Assert.Equal(FastingOccurrenceStatus.Completed, occurrences[history.Id].Status);
        Assert.Equal(history.EndedAtUtc, occurrences[history.Id].EndedAtUtc);
        Assert.Equal(FastingOccurrenceStatus.Interrupted, occurrences[active.Id].Status);
        Assert.NotNull(occurrences[active.Id].EndedAtUtc);
        Assert.Equal(FastingOccurrenceStatus.Skipped, occurrences[scheduled.Id].Status);
        Assert.Equal(FastingOccurrenceStatus.Active, occurrences[current.Id].Status);

        await migrator.MigrateAsync(previous);
        Assert.Equal(2, await context.FastingPlans.CountAsync(p => p.Status == FastingPlanStatus.Stopped));
        context.Add(Plan(owner, 5));
        await context.SaveChangesAsync();
        await migrator.MigrateAsync(migration);
        Assert.Equal(1, await context.FastingPlans.CountAsync(p => p.UserId == owner.Id && p.Status == FastingPlanStatus.Active));

        await migrator.MigrateAsync("20261214205455_GuardFastingDurationRevision");
        int[] revisions = await context.FastingOccurrences.Select(o => o.DurationRevision).ToArrayAsync();
        Assert.Equal(4, revisions.Length);
        Assert.All(revisions, revision => Assert.Equal(0, revision));
    }

    // Historical migrations must not require columns added by a later version of the EF model.
    private static async Task SeedLegacyOccurrencesAsync(FoodDiaryDbContext context, params FastingOccurrence[] occurrences) {
        foreach (FastingOccurrence row in occurrences) {
            await context.Database.ExecuteSqlAsync($"""
                INSERT INTO "FastingOccurrences"
                    ("Id", "PlanId", "UserId", "Kind", "Status", "SequenceNumber", "ScheduledForUtc", "StartedAtUtc",
                     "EndedAtUtc", "InitialTargetHours", "AddedTargetHours", "CreatedOnUtc")
                VALUES ({row.Id.Value}, {row.PlanId.Value}, {row.UserId.Value}, {row.Kind.ToString()}, {row.Status.ToString()},
                    {row.SequenceNumber}, {row.ScheduledForUtc}, {row.StartedAtUtc}, {row.EndedAtUtc},
                    {row.InitialTargetHours}, {row.AddedTargetHours}, {row.CreatedOnUtc})
                """);
        }
    }

    [RequiresDockerFact]
    public async Task ConcurrentFastingStarts_CommitOneWindowAndAllowRestartAfterStopAsync() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"start-{Guid.NewGuid():N}@example.test", "hash");
        seed.Users.Add(owner);
        await seed.SaveChangesAsync();
        DbContextOptions<FastingDbContext> options = new DbContextOptionsBuilder<FastingDbContext>()
            .UseNpgsql(seed.Database.GetConnectionString()).Options;
        await using var first = new FastingDbContext(options);
        await using var second = new FastingDbContext(options);
        var command = new StartFastingCommand(owner.Id.Value, "Fast16Eat8", PlanType: null, PlannedDurationHours: null,
            CyclicFastDays: null, CyclicEatDays: null, CyclicEatDayFastHours: null, CyclicEatDayEatingWindowHours: null, Notes: null);
        static StartFastingCommandHandler Handler(FastingDbContext db) => new(
            new FastingPlanRepository(db.FastingPlans),
            new FastingOccurrenceRepository(db.FastingOccurrences, Substitute.For<IUserFastingReminderReadService>()),
            Substitute.For<ICurrentUserAccessService>(), TimeProvider.System);

        // Complete both reads before either request reaches its commit boundary.
        Assert.True((await Handler(first).Handle(command, CancellationToken.None)).IsSuccess);
        Assert.True((await Handler(second).Handle(command, CancellationToken.None)).IsSuccess);
        Exception?[] outcomes = await Task.WhenAll(
            Record.ExceptionAsync(() => first.SaveChangesAsync()),
            Record.ExceptionAsync(() => second.SaveChangesAsync()));

        Assert.Single(outcomes, error => error is null);
        DbUpdateConcurrencyException conflict = Assert.IsType<DbUpdateConcurrencyException>(
            Assert.Single(outcomes, error => error is not null));
        PostgresException violation = Assert.IsType<PostgresException>(conflict.InnerException?.InnerException);
        Assert.Equal("IX_FastingPlans_OneActivePerUser", violation.ConstraintName);
        FastingPlan plan = await seed.FastingPlans.SingleAsync(p => p.UserId == owner.Id);
        FastingOccurrence window = await seed.FastingOccurrences.SingleAsync(o => o.UserId == owner.Id);
        Assert.Equal(plan.Id, window.PlanId);
        DateTime stop = DateTime.UtcNow;
        window.Interrupt(stop);
        plan.Stop(stop);
        await seed.SaveChangesAsync();
        await using var retry = new FastingDbContext(options);
        Assert.True((await Handler(retry).Handle(command, CancellationToken.None)).IsSuccess);
        await retry.SaveChangesAsync();
        Assert.Equal(1, await seed.FastingPlans.CountAsync(p => p.UserId == owner.Id && p.Status == FastingPlanStatus.Active));
        Assert.Equal(1, await seed.FastingOccurrences.CountAsync(o => o.UserId == owner.Id && o.Status == FastingOccurrenceStatus.Active));
    }
}
