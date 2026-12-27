using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Infrastructure;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Modules.WeeklyCheckIn.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class WeeklyAnalysisIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    // The database records access changes with its own clock. Use a future Monday so
    // fixture setup precedes the simulated closing instant regardless of the run date.
    private static readonly DateTime Monday = DateTime.UtcNow.Date.AddDays(14 - (((int)DateTime.UtcNow.DayOfWeek + 6) % 7));
    private static readonly DateOnly Week = DateOnly.FromDateTime(Monday);

    [RequiresDockerFact]
    public async Task ConcurrentRecovery_LinksTheCoveredWeekToTheOriginalTrialAndRejectsDuplicates() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        DateTime start = Monday.AddHours(5);
        DateTime end = start.AddDays(7);
        User user = Enroll();
        user.StartPremiumTrial(start, TimeSpan.FromDays(7));
        user.SetManualPremiumGrant(Monday.AddDays(7), "Granted until close");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        var clock = new Clock(start);
        await using ServiceProvider provider = CreateServices(context, clock);
        AnalysisReservation early = await ReserveAsync(provider, user, Week);
        Guid trial = Assert.IsType<Guid>(early.TrialId);
        Assert.Null(early.WeekId);
        Assert.False(await CanProcessAsync(provider, user, trial));

        clock.Now = end.AddDays(2);
        AnalysisReservation[] recovered = await Task.WhenAll(ReserveAsync(provider, user, Week), ReserveAsync(provider, user, Week));
        Assert.Equal(recovered[0], recovered[1]);
        Assert.Equal(trial, recovered[0].TrialId);
        Guid linked = Assert.IsType<Guid>(recovered[0].WeekId);
        Assert.True(await CanProcessAsync(provider, user, trial));
        Assert.False(await CanProcessAsync(provider, user, linked));
        List<WeeklyNutritionAnalysis> rows = await context.Set<WeeklyNutritionAnalysis>().AsNoTracking().ToListAsync();
        Assert.Equal(2, rows.Count);
        WeeklyNutritionAnalysis original = Assert.Single(rows, x => x.Id == trial);
        Assert.Equal(AnalysisKind.Trial, original.Kind);
        Assert.Equal(start, original.StartUtc);
        Assert.Equal(end, original.EndUtc);
        Assert.Equal("ru", original.Language);
        WeeklyNutritionAnalysis week = Assert.Single(rows, x => x.Id == linked);
        Assert.Equal(AnalysisKind.Week, week.Kind);
        Assert.Equal(AnalysisBasis.ManualPremium, week.Basis);
        Assert.Equal(AnalysisStatus.LinkedToTrial, week.Status);
        Assert.Equal(trial, week.TrialReportId);

        foreach (WeeklyNutritionAnalysis row in rows) {
            var grant = new AnalysisAuthorization(row.UserId, row.ConsentId, row.ConsentVersion, row.Language, row.Basis);
            var period = new AnalysisPeriod(row.LocalStart, row.TimeZoneId, row.StartUtc, row.EndUtc);
            context.Add(WeeklyNutritionAnalysis.Reserve(grant, period, clock.Now));
            DbUpdateException error = await Assert.ThrowsAsync<DbUpdateException>(() => context.SaveChangesAsync());
            Assert.Equal(PostgresErrorCodes.UniqueViolation, Assert.IsType<PostgresException>(error.InnerException).SqlState);
            context.ChangeTracker.Clear();
        }
    }

    [RequiresDockerFact]
    public async Task PaidCoverage_RawRoleRemovalAfterCloseAndRelocationPreserveTheOriginalWeek() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        User user = Enroll();
        DateTime end = Monday.AddDays(7);
        user.SetPremiumAccessEnd(end);
        if (!await context.Roles.AnyAsync(role => role.Name == RoleNames.Premium)) {
            context.Roles.Add(Role.Create(RoleNames.Premium));
        }
        context.Users.Add(user);
        await context.SaveChangesAsync();
        await context.Database.ExecuteSqlAsync($"""
            INSERT INTO "UserRoles" ("UserId", "RoleId")
            SELECT {user.Id.Value}, "Id" FROM "Roles" WHERE "Name" = 'Premium'
            """);
        await context.Database.ExecuteSqlAsync($"""
            DELETE FROM "UserRoles" WHERE "UserId" = {user.Id.Value}
            """);
        user.SetTimeZone("Asia/Kathmandu");
        await context.SaveChangesAsync();
        // Replay the deletion and move as if they happened an hour after close.
        DateTime removal = end.AddHours(1);
        await context.Database.ExecuteSqlAsync($"""
            UPDATE "UserWeeklyAnalysisWindows" SET "UntilUtc" = {removal}
            WHERE "UserId" = {user.Id.Value} AND "HasPremiumRole";
            UPDATE "UserWeeklyAnalysisWindows" SET "FromUtc" = {removal}, "UntilUtc" = CASE
                WHEN "UntilUtc" IS NOT NULL THEN {removal} END
            WHERE "UserId" = {user.Id.Value} AND NOT "HasPremiumRole" AND "Id" >
                (SELECT max("Id") FROM "UserWeeklyAnalysisWindows" WHERE "UserId" = {user.Id.Value} AND "HasPremiumRole")
            """);
        var clock = new Clock(end.AddDays(1));
        await using ServiceProvider provider = CreateServices(context, clock);
        AnalysisReservation decision = await ReserveAsync(provider, user, Week);
        Assert.Null(decision.TrialId);
        Guid id = Assert.IsType<Guid>(decision.WeekId);
        WeeklyNutritionAnalysis saved = await context.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync();
        Assert.Equal(AnalysisBasis.Premium, saved.Basis);
        Assert.Equal("UTC", saved.TimeZoneId);
        Assert.Equal(end, saved.EndUtc);
        Assert.True(await CanProcessAsync(provider, user, id));
        clock.Now = end.AddDays(8);
        Assert.Null((await ReserveAsync(provider, user, Week.AddDays(7))).WeekId);
    }

    [RequiresDockerFact]
    public async Task WithdrawalOrDeletion_CancelsPendingWorkAndDoesNotResurrectAnOldGrant() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var clock = new Clock(Monday.AddDays(8));
        await using ServiceProvider provider = CreateServices(context, clock);
        foreach (bool delete in new[] { false, true }) {
            User user = Enroll();
            user.StartPremiumTrial(Monday, TimeSpan.FromDays(7));
            context.Users.Add(user);
            await context.SaveChangesAsync();
            AnalysisReservation reserved = await ReserveAsync(provider, user, Week);
            Assert.Null(reserved.WeekId);
            Guid trial = Assert.IsType<Guid>(reserved.TrialId);
            if (delete) {
                user.DeleteAccount(clock.Now);
            } else {
                user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: false, PrivacyNoticeVersions.Current, clock.Now);
            }
            await context.SaveChangesAsync();
            Assert.Equal(AnalysisStatus.Cancelled, await context.Set<WeeklyNutritionAnalysis>().AsNoTracking()
                .Where(x => x.Id == trial).Select(x => x.Status).SingleAsync());
            Assert.False(await CanProcessAsync(provider, user, trial));
            if (!delete) {
                Accept(user, PrivacyConsentPurpose.HealthTracking, clock.Now);
                Accept(user, PrivacyConsentPurpose.WeeklyNutritionAnalysis, clock.Now);
                await context.SaveChangesAsync();
            }
            Assert.Equal(AnalysisReservation.None, await ReserveAsync(provider, user, Week));
            Assert.False(await CanProcessAsync(provider, user, trial));
            context.Users.Remove(user);
            await context.SaveChangesAsync();
            Assert.Empty(await context.Set<WeeklyNutritionAnalysis>().AsNoTracking().ToListAsync());
        }
    }

    [RequiresDockerFact]
    public async Task Rollout_ExcludesExpiredTrialsAndAllowsShortOverlapWithoutDuplicatingTrial() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        User user = Enroll();
        user.StartPremiumTrial(Monday.AddDays(-5), TimeSpan.FromDays(7));
        user.SetManualPremiumGrant(Monday.AddDays(8), "Short overlap");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        var clock = new Clock(Monday.AddDays(9));
        await using ServiceProvider late = CreateServices(context, clock, Monday.AddDays(8));
        Assert.Equal(AnalysisReservation.None, await ReserveAsync(late, user, Week));
        await using ServiceProvider active = CreateServices(context, clock, Monday);
        AnalysisReservation result = await ReserveAsync(active, user, Week);
        Assert.True(await CanProcessAsync(active, user, Assert.IsType<Guid>(result.TrialId)));
        Assert.True(await CanProcessAsync(active, user, Assert.IsType<Guid>(result.WeekId)));
    }

    private static User Enroll() {
        var user = User.Create($"weekly-{Guid.NewGuid():N}@example.com", "hash");
        user.SetLanguage("ru");
        user.SetTimeZone("UTC");
        DateTime now = DateTime.UtcNow;
        Accept(user, PrivacyConsentPurpose.HealthTracking, now);
        Accept(user, PrivacyConsentPurpose.AiProcessing, now);
        Accept(user, PrivacyConsentPurpose.WeeklyNutritionAnalysis, now);
        return user;
    }

    private static void Accept(User user, PrivacyConsentPurpose purpose, DateTime now) =>
        user.RecordPrivacyConsent(purpose, granted: true, PrivacyNoticeVersions.ForPurpose(purpose), now);

    private static ServiceProvider CreateServices(FoodDiaryDbContext context, Clock clock, DateTime? enabled = null) {
        var services = new ServiceCollection();
        services.AddSingleton<TimeProvider>(clock);
        services.AddInfrastructure(new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?>(StringComparer.Ordinal) {
                ["ConnectionStrings:DefaultConnection"] = context.Database.GetConnectionString(),
            }).Build());
        services.AddUsersPersistence().AddWeeklyAnalysisPersistence(new WeeklyAnalysisOptions {
            EnabledFromUtc = new DateTimeOffset(enabled ?? Monday.AddDays(-14)),
        });
        services.Replace(ServiceDescriptor.Singleton(Substitute.For<IDomainEventPublisher>()));
        return services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
    }

    private static async Task<AnalysisReservation> ReserveAsync(ServiceProvider provider, User user, DateOnly week) {
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisRegistry>().ReserveAsync(user.Id, week, CancellationToken.None);
    }

    private static async Task<bool> CanProcessAsync(ServiceProvider provider, User user, Guid reportId) {
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisRegistry>().CanProcessAsync(user.Id, reportId, CancellationToken.None);
    }

    [ExcludeFromCodeCoverage]
    private sealed class Clock(DateTime now) : TimeProvider {
        public DateTime Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => new(Now);
    }
}
