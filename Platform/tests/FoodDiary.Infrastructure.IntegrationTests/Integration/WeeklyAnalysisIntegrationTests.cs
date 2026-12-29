using FoodDiary.Mediator;
using FoodDiary.Results;
using FoodDiary.Modules.Ai.Contracts.Assistant;
using FoodDiary.Modules.Ai.Contracts.Commands.GenerateWeeklyReport;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Contracts.WeeklyAnalysis;
using FoodDiary.Modules.Ai.Domain.ValueObjects;
using FoodDiary.Modules.Ai.Infrastructure;
using FoodDiary.Modules.AiPromptTemplates.Infrastructure;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.BodyMetrics.Infrastructure;
using FoodDiary.Modules.FeatureRollouts.Domain.Entities;
using FoodDiary.Modules.FeatureRollouts.Infrastructure;
using FoodDiary.Modules.FeatureRollouts.Infrastructure.Persistence;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Infrastructure;
using FoodDiary.Modules.Notifications.Application;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Infrastructure;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Modules.Users.Infrastructure;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using FoodDiary.Modules.WeeklyCheckIn.Application;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.ChangeAssistantSettings;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.SendAssistantMessage;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetAssistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.DeleteWeeklyAnalysis;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.MarkWeeklyAnalysisViewed;
using FoodDiary.Modules.WeeklyCheckIn.Application.Models;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalyses;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalysis;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Modules.WeeklyCheckIn.Infrastructure;
using FoodDiary.ReadModel.Composition;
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
    public async Task Assistant_RevocationFromSecondDeviceFencesPaidAnswerAndPreservesReceipt() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, _) = await SeedDiaryAsync(db);
        var clock = new Clock(Monday.AddDays(2));
        IAssistantClient client = Substitute.For<IAssistantClient>();
        client.AssistantModel.Returns(AssistantBudget.Model);
        await using ServiceProvider provider = CreateServices(db, clock,
            pilot: new AssistantOptions { DiaryEnabled = true },
            assistantClient: client);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(40));
        CancellationToken token = timeout.Token;
        var settings = new AssistantSettings(0, Accepted: true, 7, IncludeGoals: false, MemoryEnabled: false, "off", "en");
        await using AsyncServiceScope first = provider.CreateAsyncScope();
        FeatureRolloutsDbContext rollout = first.ServiceProvider.GetRequiredService<FeatureRolloutsDbContext>();
        rollout.FeatureRollouts.Add(new FeatureRollout(AssistantFeature.Key, "Testers"));
        rollout.FeatureTesters.Add(new FeatureTester(user.Id));
        await rollout.SaveChangesAsync(token);
        ISender owner = first.ServiceProvider.GetRequiredService<ISender>();
        AssistantState state = (await owner.Send(new ChangeAssistantSettingsCommand(user.Id.Value, settings, "nutrition-assistant-v2"), token)).Value;
        var question = new SendAssistantMessageCommand(user.Id.Value, Guid.NewGuid(), state.Revision,
            "What can I add to lunch?", 0, ReportId: null);
        client.CountAssistantAsync(Arg.Any<AssistantProviderRequest>(), Arg.Any<CancellationToken>()).Returns(async call => {
            AssistantProviderRequest input = call.Arg<AssistantProviderRequest>();
            Assert.True(await input.CanTransferAsync(token));
            Assert.DoesNotContain(user.Id.Value.ToString(), input.Data, StringComparison.Ordinal);
            return new AssistantProviderResponse(InputTokens: 180);
        });
        client.SendAssistantAsync(Arg.Any<AssistantProviderRequest>(), Arg.Any<CancellationToken>()).Returns(async call => {
            AssistantProviderRequest input = call.Arg<AssistantProviderRequest>();
            Assert.True(await input.CanTransferAsync(token));
            await using AsyncServiceScope otherScope = provider.CreateAsyncScope();
            ISender other = otherScope.ServiceProvider.GetRequiredService<ISender>();
            Result<AssistantState> concurrent = await other.Send(question with { OperationId = Guid.NewGuid() }, token);
            Assert.Equal("Assistant.Changed", concurrent.Error.Code);
            AssistantSettings revoke = settings with { Revision = state.Revision, Accepted = false };
            Assert.True((await other.Send(new ChangeAssistantSettingsCommand(user.Id.Value, revoke, NoticeVersion: null), token)).IsSuccess);
            Assert.False(await input.CanTransferAsync(token));
            return new AssistantProviderResponse(Output: """
                {"askExperience":false,"text":"Try a side salad.","followUp":null,"offTopic":false,"suggestedMemory":null,"suggestedExperiment":null,"action":null}
                """, Usage: AiTokenUsage.FromCounts(180, 30, 210));
        });

        Result<AssistantState> result = await owner.Send(question, token);
        Assert.Equal("Assistant.Changed", result.Error.Code);
        await using AsyncServiceScope after = provider.CreateAsyncScope();
        Result<AssistantState> read = await after.ServiceProvider.GetRequiredService<ISender>().Send(new GetAssistantQuery(user.Id.Value), token);
        Assert.Empty(read.Value.Messages);
        Assert.False(read.Value.Settings.Accepted);
        AssistantReceipt receipt = await db.Set<AssistantReceipt>().AsNoTracking().SingleAsync(x => x.UserId == user.Id, token);
        Assert.True(receipt.Settled);
        Assert.False(receipt.Published);
        Assert.Equal(180, receipt.InputTokens);
        Assert.Equal(30, receipt.OutputTokens);
        Assert.True(receipt.Microusd > 0);
        await client.Received(1).SendAssistantAsync(Arg.Any<AssistantProviderRequest>(), Arg.Any<CancellationToken>());
    }

    [RequiresDockerFact]
    public async Task Rollout_StagedPilotRestrictsExistingQueueAndDefersPushUntilResume() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User outside, _) = await SeedDiaryAsync(db);
        (User pilot, _) = await SeedDiaryAsync(db);
        await EnableWeeklyPushAsync(db, pilot);
        var clock = new Clock(Monday.AddDays(7).AddHours(10));
        IWeeklyAnalysisClient client = WeeklyClient();
        CancellationToken token = CancellationToken.None;
        ServiceProvider Host(bool schedule, bool process, bool notify, params Guid[] owners) =>
            CreateServices(db, clock, weeklyClient: client, rollout: new WeeklyAnalysisOptions {
                EnabledFromUtc = new DateTimeOffset(Monday),
                PilotFromUtc = owners.ToDictionary(id => id.ToString("D"), _ => new DateTimeOffset(Monday), StringComparer.OrdinalIgnoreCase),
                SchedulerEnabled = schedule,
                ProcessingEnabled = process,
                NotificationEnabled = notify,
            });

        Guid id;
        await using (ServiceProvider closed = Host(schedule: true, process: true, notify: true)) {
            Assert.Null((await ReserveAsync(closed, pilot, Week)).WeekId);
        }
        await using (ServiceProvider planning = Host(schedule: true, process: false, notify: false, owners: [outside.Id.Value, pilot.Id.Value])) {
            Assert.NotNull((await ReserveAsync(planning, outside, Week)).WeekId);
            id = Assert.IsType<Guid>((await ReserveAsync(planning, pilot, Week)).WeekId);
            Assert.False(await ProcessAsync(planning));
            await client.DidNotReceiveWithAnyArgs().CountWeeklyAsync(default!, default!, default!, default);
        }
        await using (ServiceProvider generating = Host(schedule: false, process: true, notify: false, owners: [pilot.Id.Value])) {
            Assert.True(await ProcessAsync(generating));
            Assert.False(await ProcessAsync(generating));
            await using AsyncServiceScope scope = generating.CreateAsyncScope();
            WeeklyAnalysisDelivery delivery = scope.ServiceProvider.GetRequiredService<WeeklyAnalysisDelivery>();
            Assert.Empty(await delivery.DueAsync(afterUtc: null, Guid.Empty, token));
            Assert.False(await delivery.DeliverAsync(pilot.Id, id, (_, _, _) => throw new InvalidOperationException(), token));
        }
        await using (ServiceProvider publishing = Host(schedule: false, process: false, notify: true, owners: [pilot.Id.Value])) {
            await using AsyncServiceScope scope = publishing.CreateAsyncScope();
            WeeklyAnalysisDelivery delivery = scope.ServiceProvider.GetRequiredService<WeeklyAnalysisDelivery>();
            Assert.Equal(id, Assert.Single(await delivery.DueAsync(afterUtc: null, Guid.Empty, token)).ReportId);
            INotificationWriter writer = scope.ServiceProvider.GetRequiredService<INotificationWriter>();
            Assert.True(await delivery.DeliverAsync(pilot.Id, id, writer.AddAsync, token));
        }
        await using (ServiceProvider paused = Host(schedule: false, process: false, notify: false, owners: [pilot.Id.Value])) {
            await using AsyncServiceScope scope = paused.CreateAsyncScope();
            WeeklyAnalysisPushDecision decision = await scope.ServiceProvider.GetRequiredService<IWeeklyAnalysisPushEligibility>()
                .CheckAsync(pilot.Id, id, token);
            Assert.Equal(WeeklyAnalysisPushDecision.Defer(clock.Now.AddMinutes(15)), decision);
            Assert.Single(await db.NotificationWebPushOutbox.ToListAsync(token));
        }
        clock.Now = clock.Now.AddMinutes(15);
        await using ServiceProvider resumed = Host(schedule: false, process: false, notify: true, owners: [pilot.Id.Value]);
        await using AsyncServiceScope check = resumed.CreateAsyncScope();
        Assert.Equal(WeeklyAnalysisPushDecision.Send, await check.ServiceProvider.GetRequiredService<IWeeklyAnalysisPushEligibility>()
            .CheckAsync(pilot.Id, id, token));
        Assert.Equal(AnalysisStatus.Pending, (await db.Set<WeeklyNutritionAnalysis>().AsNoTracking()
            .SingleAsync(report => report.UserId == outside.Id, token)).Status);
        await client.ReceivedWithAnyArgs(1).SendWeeklyAsync(default!, default!, default!, default);
    }

    [RequiresDockerFact]
    public async Task Rollout_PaidWeekAndSaturdayTrialProduceOneReportAndNoticeEachAfterRestart() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User paid, _) = await SeedDiaryAsync(db);
        DateTime saturday = Monday.AddDays(5);
        (User trial, _) = await SeedDiaryAsync(db, trial: true, diaryStart: saturday);
        var clock = new Clock(saturday.AddDays(7).AddHours(10));
        IWeeklyAnalysisClient client = WeeklyClient();
        CancellationToken token = CancellationToken.None;
        for (int pass = 0; pass < 2; pass++) {
            await using ServiceProvider provider = CreateServices(db, clock, Monday, weeklyClient: client);
            await using AsyncServiceScope scope = provider.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisScheduler>().RunAsync(token);
            int expected = pass == 0 ? 2 : 0;
            for (int index = 0; index < expected; index++) {
                Assert.True(await ProcessAsync(provider));
            }
            Assert.False(await ProcessAsync(provider));
            WeeklyAnalysisDelivery delivery = scope.ServiceProvider.GetRequiredService<WeeklyAnalysisDelivery>();
            INotificationWriter writer = scope.ServiceProvider.GetRequiredService<INotificationWriter>();
            IReadOnlyList<(UserId Owner, Guid ReportId, DateTime Due)> due = await delivery.DueAsync(afterUtc: null, Guid.Empty, token);
            Assert.Equal(expected, due.Count);
            foreach ((UserId owner, Guid reportId, _) in due) {
                Assert.True(await delivery.DeliverAsync(owner, reportId, writer.AddAsync, token));
            }
        }

        WeeklyNutritionAnalysis[] reports = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().ToArrayAsync(token);
        Assert.Equal(2, reports.Length);
        Assert.All(reports, report => Assert.Equal(AnalysisStatus.Completed, report.Status));
        Assert.Equal(Monday, Assert.Single(reports, r => r.UserId == paid.Id).StartUtc);
        WeeklyNutritionAnalysis expired = Assert.Single(reports, r => r.UserId == trial.Id);
        Assert.Equal(AnalysisKind.Trial, expired.Kind);
        Assert.Equal(saturday, expired.StartUtc);
        Assert.Equal(saturday.AddDays(7), expired.EndUtc);
        Assert.True(expired.CompletedAtUtc > expired.EndUtc);
        Assert.Equal(2, await db.Notifications.CountAsync(token));
        Assert.Single(await db.Notifications.Where(n => n.UserId == trial.Id).ToListAsync(token));
        Assert.Single(await db.Notifications.Where(n => n.UserId == paid.Id).ToListAsync(token));
        await client.ReceivedWithAnyArgs(2).SendWeeklyAsync(default!, default!, default!, default);
    }

    [RequiresDockerFact]
    public async Task Rollout_WithdrawalEmptyDiaryAndProviderRejectionNeverPublish() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User withdrawn, _) = await SeedDiaryAsync(db);
        (User rejected, _) = await SeedDiaryAsync(db);
        User empty = Enroll();
        empty.SetManualPremiumGrant(Monday.AddDays(7), "Access at close");
        db.Users.Add(empty);
        await db.SaveChangesAsync();
        var clock = new Clock(Monday.AddDays(7).AddHours(10));
        IWeeklyAnalysisClient client = WeeklyClient();
        client.SendWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse("rejected"));
        await using ServiceProvider provider = CreateServices(db, clock, Monday, weeklyClient: client);
        CancellationToken token = CancellationToken.None;
        foreach (User user in new[] { withdrawn, rejected, empty }) {
            Assert.NotNull((await ReserveAsync(provider, user, Week)).WeekId);
        }
        withdrawn.RecordPrivacyConsent(PrivacyConsentPurpose.WeeklyNutritionAnalysis, granted: false,
            PrivacyNoticeVersions.ForPurpose(PrivacyConsentPurpose.WeeklyNutritionAnalysis), clock.Now);
        await db.SaveChangesAsync(token);
        for (int index = 0; index < 3 && await ProcessAsync(provider); index++) {
            // At most three due claims. Revocation can cancel before the claim.
        }
        Assert.False(await ProcessAsync(provider));
        await client.ReceivedWithAnyArgs(1).SendWeeklyAsync(default!, default!, default!, default);
        await client.ReceivedWithAnyArgs(1).CountWeeklyAsync(default!, default!, default!, default);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        Assert.Empty(await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisDelivery>().DueAsync(afterUtc: null, Guid.Empty, token));
        Assert.All(await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().ToListAsync(token), row => Assert.Null(row.VerifiedResultJson));
        Assert.Empty(await db.Notifications.ToListAsync(token));
        Assert.Empty(await db.NotificationWebPushOutbox.ToListAsync(token));
    }

    [RequiresDockerFact]
    public async Task Scheduler_RespectsIndividualAdmissionAndSkipsOverloadedOwner() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        User busy = Enroll();
        User late = Enroll();
        User original = Enroll();
        foreach (User user in new[] { busy, late, original }) {
            user.SetManualPremiumGrant(Monday.AddDays(15), "Two weeks");
            db.Users.Add(user);
        }
        await db.SaveChangesAsync();
        DateTime close = Monday.AddDays(14);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO "UserWeeklyAnalysisWindows"
                ("UserId","ConsentId","FromUtc","UntilUtc","TimeZoneId","HasPremiumRole","ManualEndsAtUtc")
            SELECT "UserId","ConsentId",{close} - n * interval '1 minute',
                {close} - (n - 1) * interval '1 minute',"TimeZoneId",false,"ManualEndsAtUtc"
            FROM "UserWeeklyAnalysisWindows", generate_series(1,129) AS n
            WHERE "UserId" = {busy.Id.Value} AND "UntilUtc" IS NULL
            """);
        var clock = new Clock(close.AddHours(10));
        await using ServiceProvider provider = CreateServices(db, clock, rollout: new WeeklyAnalysisOptions {
            EnabledFromUtc = new DateTimeOffset(Monday),
            SchedulerEnabled = true,
            AllEligibleUsers = true,
            AllEligibleFromUtc = new DateTimeOffset(Monday.AddDays(8)),
            PilotFromUtc = { [original.Id.Value.ToString("D")] = new DateTimeOffset(Monday) },
        });
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisScheduler>().RunAsync(CancellationToken.None);
        WeeklyNutritionAnalysis[] reports = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().ToArrayAsync();
        Assert.Equal(3, reports.Length);
        Assert.Equal(Monday.AddDays(7), Assert.Single(reports, row => row.UserId == late.Id).StartUtc);
        Assert.DoesNotContain(reports, row => row.UserId == busy.Id);
        Assert.Equal(2, reports.Count(row => row.UserId == original.Id));
    }

    [RequiresDockerFact]
    public async Task Scheduler_ReplaysMissedLocalClosesAndMidweekTrialOnceAfterNine() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        User paid = Enroll();
        paid.SetTimeZone("Asia/Tokyo");
        paid.SetManualPremiumGrant(Monday.AddDays(14), "Two missed weeks");
        User trial = Enroll();
        trial.StartPremiumTrial(Monday.AddDays(2).AddHours(17), TimeSpan.FromDays(7));
        context.Users.AddRange(paid, trial);
        await context.SaveChangesAsync();
        var clock = new Clock(Monday.AddDays(14).AddHours(4));
        await using ServiceProvider provider = CreateServices(context, clock, Monday);
        for (int i = 0; i < 2; i++) {
            await using AsyncServiceScope scope = provider.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisScheduler>().RunAsync(CancellationToken.None);
        }

        List<WeeklyNutritionAnalysis> rows = await context.Set<WeeklyNutritionAnalysis>().AsNoTracking().ToListAsync();
        Assert.Equal(3, rows.Count);
        Assert.Equal(Monday.AddDays(9).AddHours(17), Assert.Single(rows, row => row.UserId == trial.Id).ScheduledAtUtc);
        Assert.All(rows.Where(row => row.UserId == paid.Id), row =>
            Assert.InRange(row.ScheduledAtUtc, row.EndUtc.AddHours(6), row.EndUtc.AddHours(9).AddTicks(-1)));
    }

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

    [RequiresDockerFact]
    public async Task Preparation_UsesOneSnapshotAndPreservesItAfterConcurrentEdits() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, Meal[] meals) = await SeedDiaryAsync(db);
        var clock = new Clock(Monday.AddDays(8));
        await using ServiceProvider provider = CreateServices(db, clock, beforeGoals: async token => {
            using IDisposable change = DomainTime.Override(new Clock(Monday.AddDays(3)));
            user.UpdateGoals(new UserGoalUpdate(DailyCalorieTarget: 2500));
            meals[6].ApplyNutrition(new MealNutritionUpdate(700, 20, 25, 40, 5, 0, IsAutoCalculated: false));
            await db.SaveChangesAsync(token);
        });
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, user, Week)).WeekId);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        WeeklyAnalysisPreparation service = scope.ServiceProvider.GetRequiredService<WeeklyAnalysisPreparation>();
        PreparedAnalysis prepared = Assert.IsType<PreparedAnalysis>(await service.PrepareAsync(user.Id, id, CancellationToken.None));
        AnalysisDay day = Assert.IsType<AnalysisInput>(prepared.Input).Days[3];
        Assert.Equal(1000, day.Recorded?.Calories);
        Assert.Equal(2000, day.Goal?.Calories);
        Assert.True(await service.HasChangedAsync(user.Id, id, CancellationToken.None));
        Assert.Null(await service.PrepareAsync(user.Id, id, CancellationToken.None));
        WeeklyNutritionAnalysis saved = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync(r => r.Id == id);
        Assert.Equal(prepared.DataVersion, saved.DataVersion);
        Assert.DoesNotContain("meals", saved.FactsJson!, StringComparison.OrdinalIgnoreCase);
    }

    [RequiresDockerFact]
    public async Task Preparation_EmptyDiaryStopsWithoutInputAndOnlyOwnerCanCheckForChanges() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        User user = Enroll();
        User other = Enroll();
        user.SetManualPremiumGrant(Monday.AddDays(7), "Access at close");
        db.Users.AddRange(user, other);
        await db.SaveChangesAsync();
        var clock = new Clock(Monday.AddDays(8));
        await using ServiceProvider provider = CreateServices(db, clock);
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, user, Week)).WeekId);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        WeeklyAnalysisPreparation service = scope.ServiceProvider.GetRequiredService<WeeklyAnalysisPreparation>();
        Assert.Null(await service.PrepareAsync(other.Id, id, CancellationToken.None));
        PreparedAnalysis prepared = Assert.IsType<PreparedAnalysis>(await service.PrepareAsync(user.Id, id, CancellationToken.None));
        Assert.Null(prepared.Input);
        clock.Now = clock.Now.AddHours(1);
        Assert.False(await service.HasChangedAsync(user.Id, id, CancellationToken.None));
        Assert.Null(await service.HasChangedAsync(other.Id, id, CancellationToken.None));
        Assert.Null(await service.PrepareAsync(user.Id, id, CancellationToken.None));
        WeeklyNutritionAnalysis saved = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync(r => r.Id == id);
        Assert.Equal(AnalysisStatus.InsufficientData, saved.Status);
    }

    [RequiresDockerFact]
    public async Task Preparation_ReplayRetainsOriginalCutoffAndNoticesGoalOnlyEdit() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, _) = await SeedDiaryAsync(db);
        var clock = new Clock(Monday.AddDays(8));
        await using ServiceProvider provider = CreateServices(db, clock);
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, user, Week)).WeekId);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        WeeklyAnalysisPreparation service = scope.ServiceProvider.GetRequiredService<WeeklyAnalysisPreparation>();
        PreparedAnalysis first = Assert.IsType<PreparedAnalysis>(await service.PrepareAsync(user.Id, id, CancellationToken.None));
        Assert.Equal(clock.Now, first.CutoffUtc);
        clock.Now = clock.Now.AddHours(1);
        PreparedAnalysis replay = Assert.IsType<PreparedAnalysis>(await service.PrepareAsync(user.Id, id, CancellationToken.None));
        Assert.Equal(first.DataVersion, replay.DataVersion);
        Assert.Equal(first.CutoffUtc, replay.CutoffUtc);
        Assert.False(await service.HasChangedAsync(user.Id, id, CancellationToken.None));
        using IDisposable change = DomainTime.Override(new Clock(Monday.AddDays(4)));
        user.UpdateGoals(new UserGoalUpdate(DailyCalorieTarget: 2300));
        await db.SaveChangesAsync();
        Assert.True(await service.HasChangedAsync(user.Id, id, CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task Preparation_WithdrawalBetweenReadsPreventsRecordingAnySnapshot() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, _) = await SeedDiaryAsync(db);
        var clock = new Clock(Monday.AddDays(8));
        await using ServiceProvider provider = CreateServices(db, clock, beforeGoals: async token => {
            const PrivacyConsentPurpose purpose = PrivacyConsentPurpose.WeeklyNutritionAnalysis;
            user.RecordPrivacyConsent(purpose, granted: false, PrivacyNoticeVersions.ForPurpose(purpose), clock.Now);
            await db.SaveChangesAsync(token);
        });
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, user, Week)).WeekId);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        WeeklyAnalysisPreparation service = scope.ServiceProvider.GetRequiredService<WeeklyAnalysisPreparation>();
        Assert.Null(await service.PrepareAsync(user.Id, id, CancellationToken.None));
        WeeklyNutritionAnalysis saved = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync(r => r.Id == id);
        Assert.Equal(AnalysisStatus.Cancelled, saved.Status);
        Assert.Null(saved.DataVersion);
        Assert.Null(saved.FactsJson);
    }

    [RequiresDockerFact]
    public async Task Generation_OnlyTheOriginalTrialCanSpendAfterExpiryAndReplayCannotRedispatch() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, _) = await SeedDiaryAsync(db, trial: true);
        User other = Enroll();
        db.Users.Add(other);
        await db.SaveChangesAsync();
        var clock = new Clock(Monday.AddHours(3));
        IWeeklyAnalysisClient client = Substitute.For<IWeeklyAnalysisClient>();
        client.WeeklyModel.Returns("test-model");
        client.CountWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(InputTokens: 3700));
        client.SendWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(Output: Reply, Usage: AiTokenUsage.FromCounts(3700, 580, 4280)));
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: client);
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, user, Week)).TrialId);
        WeeklyNutritionAnalysis saved = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync(r => r.Id == id);
        Assert.Equal(64, saved.PromptVersion!.Length);
        Assert.Equal("weekly-v3", saved.SchemaVersion);
        Assert.Equal("test-model", saved.Model);
        Assert.Null((await GenerateAsync(provider, user, id)).VerifiedJson);
        clock.Now = Monday.AddDays(8);
        await using AsyncServiceScope worker = provider.CreateAsyncScope();
        Assert.NotNull(await worker.ServiceProvider.GetRequiredService<IWeeklyAnalysisStore>().ClaimAsync(clock.Now, CancellationToken.None));
        Assert.Null((await GenerateAsync(provider, other, id)).VerifiedJson);
        Assert.Contains("weeklyFocus", (await GenerateAsync(provider, user, id)).VerifiedJson, StringComparison.Ordinal);
        Assert.Equal("duplicate", (await GenerateAsync(provider, user, id)).Failure);
        await client.Received(1).CountWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>());
        await client.Received(1).SendWeeklyAsync(Arg.Is<string>(s => s.StartsWith("You are", StringComparison.Ordinal)),
            Arg.Is<string>(s => s.Contains("\"locale\":\"ru\"", StringComparison.Ordinal) &&
                s.Contains("\"period\":\"trial\"", StringComparison.Ordinal)), "weekly-v3", Arg.Any<CancellationToken>());
        Assert.Single(await db.AiQuotaReservations.Where(r => r.UserId == user.Id.Value).ToListAsync());
    }

    [RequiresDockerFact]
    public async Task Queue_ConcurrentWorkersShareThreeSlotsAndFenceExpiredAttempts() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        var clock = new Clock(Monday.AddDays(8));
        await using ServiceProvider provider = CreateServices(db, clock);
        for (int i = 0; i < 4; i++) {
            (User owner, _) = await SeedDiaryAsync(db, trial: true);
            await ReserveAsync(provider, owner, Week);
        }
        async Task<AnalysisClaim?> ClaimAsync() {
            await using AsyncServiceScope scope = provider.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<IWeeklyAnalysisStore>().ClaimAsync(clock.Now, CancellationToken.None);
        }

        AnalysisClaim?[] results = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => ClaimAsync()));
        Assert.Equal(3, results.OfType<AnalysisClaim>().Select(row => row.ReportId).Distinct().Count());
        Assert.Equal(3, results.Count(row => row is null));
        clock.Now = clock.Now.AddMinutes(4);
        await RecoverAsync(provider);
        Assert.Equal(3, await db.Set<WeeklyNutritionAnalysis>().CountAsync(row => row.Status == AnalysisStatus.RetryScheduled));
        clock.Now = clock.Now.AddMinutes(6);
        Assert.NotNull(await ClaimAsync());
        AnalysisClaim next = Assert.IsType<AnalysisClaim>(await ClaimAsync());
        Assert.Equal(2, next.Attempt);
        WeeklyNutritionAnalysis report = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync(row => row.Id == next.ReportId);
        Assert.False(report.Renew(1, clock.Now, beginTransfer: true));
        Assert.False(report.Fail(1, clock.Now, "timeout", clock.Now));
        Assert.False(report.Complete(1, clock.Now, Reply, clock.Now));
        Assert.True(report.Renew(2, clock.Now, beginTransfer: false));
    }

    [RequiresDockerFact]
    public async Task Queue_CrashAfterSettlementNeverRedispatchesThePaidRequest() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, _) = await SeedDiaryAsync(db, trial: true);
        var clock = new Clock(Monday.AddDays(8));
        IWeeklyAnalysisClient client = WeeklyClient();
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: client);
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, user, Week)).TrialId);
        await using AsyncServiceScope worker = provider.CreateAsyncScope();
        Assert.NotNull(await worker.ServiceProvider.GetRequiredService<IWeeklyAnalysisStore>().ClaimAsync(clock.Now, CancellationToken.None));
        Assert.NotNull((await GenerateAsync(provider, user, id)).VerifiedJson);
        // Simulate a process exit before publication.
        clock.Now = clock.Now.AddMinutes(4);
        await RecoverAsync(provider);
        Assert.False(await ProcessAsync(provider));
        WeeklyNutritionAnalysis row = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync();
        Assert.Equal(AnalysisStatus.Failed, row.Status);
        Assert.Equal("ambiguous_charge", row.FailureCode);
        Assert.Null(row.VerifiedResultJson);
        await client.ReceivedWithAnyArgs(1).SendWeeklyAsync(default!, default!, default!, default);
    }

    [RequiresDockerFact]
    public async Task Queue_UsesLanguageAtPreparationAndStopsIfDiaryChangesWhileThrottled() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, Meal[] meals) = await SeedDiaryAsync(db, trial: true);
        var clock = new Clock(Monday.AddDays(1));
        IWeeklyAnalysisClient client = WeeklyClient();
        client.SendWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse("rate_limited", RetryAfter: TimeSpan.FromMinutes(11)));
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: client);
        await ReserveAsync(provider, user, Week);
        user.SetLanguage("en");
        await db.SaveChangesAsync();
        clock.Now = Monday.AddDays(8);
        Assert.True(await ProcessAsync(provider));
        WeeklyNutritionAnalysis row = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync();
        Assert.Equal("en", row.Language);
        clock.Now = row.NextAttemptAtUtc!.Value;
        meals[0].ApplyNutrition(new MealNutritionUpdate(700, 20, 25, 40, 5, 0, IsAutoCalculated: false));
        await db.SaveChangesAsync();
        Assert.True(await ProcessAsync(provider));
        row = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync();
        Assert.Equal("input_changed", row.FailureCode);
        Assert.Equal(AnalysisStatus.Failed, row.Status);
        Assert.Null(row.VerifiedResultJson);
        Assert.Null(row.NextAttemptAtUtc);
        await client.ReceivedWithAnyArgs(1).SendWeeklyAsync(default!, default!, default!, default);
    }

    [RequiresDockerFact]
    public async Task Queue_RespectsRetryAfterAndAtomicallySchedulesNotificationOnSuccess() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, _) = await SeedDiaryAsync(db, trial: true);
        var clock = new Clock(Monday.AddDays(8));
        IWeeklyAnalysisClient client = WeeklyClient();
        client.SendWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse("rate_limited", RetryAfter: TimeSpan.FromMinutes(11)),
                new WeeklyProviderResponse(Output: Reply, Usage: AiTokenUsage.FromCounts(3700, 580, 4280)));
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: client);
        await ReserveAsync(provider, user, Week);
        Assert.True(await ProcessAsync(provider));
        WeeklyNutritionAnalysis row = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync();
        Assert.Equal(AnalysisStatus.RetryScheduled, row.Status);
        Assert.InRange(row.NextAttemptAtUtc!.Value, clock.Now.AddMinutes(11), clock.Now.AddMinutes(11.5));
        Assert.False(await ProcessAsync(provider));
        clock.Now = row.NextAttemptAtUtc.Value;
        Assert.True(await ProcessAsync(provider));
        row = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync();
        Assert.Equal(2, row.Attempt);
        Assert.Equal(AnalysisStatus.Completed, row.Status);
        Assert.NotNull(row.VerifiedResultJson);
        Assert.Equal(clock.Now, row.NextAttemptAtUtc);
        Assert.False(await ProcessAsync(provider));
        await client.ReceivedWithAnyArgs(2).SendWeeklyAsync(default!, default!, default!, default);
    }

    [RequiresDockerFact]
    public async Task Notification_RollbackAndRacingDeliveriesPublishOnceWithoutRegeneration() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, _) = await SeedDiaryAsync(db, trial: true);
        await EnableWeeklyPushAsync(db, user);
        var clock = new Clock(Monday.AddDays(8));
        IWeeklyAnalysisClient client = WeeklyClient();
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: client);
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, user, Week)).TrialId);
        Assert.True(await ProcessAsync(provider));
        await using AsyncServiceScope reader = provider.CreateAsyncScope();
        WeeklyAnalysisDelivery delivery = reader.ServiceProvider.GetRequiredService<WeeklyAnalysisDelivery>();
        Assert.Equal(id, Assert.Single(await delivery.DueAsync(afterUtc: null, Guid.Empty, CancellationToken.None)).ReportId);
        Assert.Empty(await delivery.DueAsync(clock.Now, id, CancellationToken.None));

        async Task<bool> DeliverAsync(bool crash) {
            await using AsyncServiceScope scope = provider.CreateAsyncScope();
            INotificationWriter writer = scope.ServiceProvider.GetRequiredService<INotificationWriter>();
            return await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisDelivery>().DeliverAsync(user.Id, id,
                async (request, push, token) => {
                    await writer.AddAsync(request, push, token);
                    if (crash) {
                        throw new IOException("Simulated failure before commit.");
                    }
                }, CancellationToken.None);
        }

        await Assert.ThrowsAsync<IOException>(() => DeliverAsync(crash: true));
        Assert.Empty(await db.Notifications.AsNoTracking().ToListAsync());
        Assert.Empty(await db.NotificationWebPushOutbox.AsNoTracking().ToListAsync());
        bool[] published = await Task.WhenAll(DeliverAsync(crash: false), DeliverAsync(crash: false));
        Assert.Single(published, value => value);
        Assert.Empty(await delivery.DueAsync(afterUtc: null, Guid.Empty, CancellationToken.None));
        Notification notice = await db.Notifications.AsNoTracking().SingleAsync();
        Assert.Equal(id.ToString("D"), notice.ReferenceId);
        Assert.Equal(NotificationIntent.WeeklyNutritionAnalysisReady(id, trial: true).PayloadJson, notice.PayloadJson);
        Assert.Equal(notice.Id, (await db.NotificationWebPushOutbox.AsNoTracking().SingleAsync()).NotificationId);
        Assert.False(await ProcessAsync(provider));
        await client.ReceivedWithAnyArgs(1).SendWeeklyAsync(default!, default!, default!, default);
    }

    [RequiresDockerFact]
    public async Task Queue_ThrottlingPausesBackgroundClaimsAndStopsAfterFiveAttempts() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        var clock = new Clock(Monday.AddDays(8));
        IWeeklyAnalysisClient client = WeeklyClient();
        client.CountWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse("rate_limited"));
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: client);
        for (int i = 0; i < 4; i++) {
            (User owner, _) = await SeedDiaryAsync(db, trial: true);
            await ReserveAsync(provider, owner, Week);
        }
        for (int i = 0; i < 3; i++) {
            Assert.True(await ProcessAsync(provider));
        }
        Assert.False(await ProcessAsync(provider));
        await client.ReceivedWithAnyArgs(3).CountWeeklyAsync(default!, default!, default!, default);
        Assert.Equal(1, await db.Set<WeeklyNutritionAnalysis>().CountAsync(row => row.Status == AnalysisStatus.Pending));
        foreach (int minutes in new[] { 5, 15, 30, 60, 60, 60, 60, 60 }) {
            clock.Now = clock.Now.AddMinutes(minutes + 1);
            for (int i = 0; i < 4 && await ProcessAsync(provider); i++) {
                // Drain eligible work until the background circuit pauses again.
            }
        }
        Assert.Equal(4, await db.Set<WeeklyNutritionAnalysis>().CountAsync(row =>
            row.Status == AnalysisStatus.Failed && row.Attempt == 5));
        await client.ReceivedWithAnyArgs(20).CountWeeklyAsync(default!, default!, default!, default);
        await client.DidNotReceiveWithAnyArgs().SendWeeklyAsync(default!, default!, default!, default);
    }

    [RequiresDockerFact]
    public async Task Notification_RechecksOwnerOriginalConsentAndLocalWindowAfterTrialExpiry() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, _) = await SeedDiaryAsync(db, trial: true);
        var clock = new Clock(Monday.AddDays(8));
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: WeeklyClient());
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, user, Week)).TrialId);
        Assert.True(await ProcessAsync(provider));

        async Task<WeeklyAnalysisPushDecision> CheckAsync(Guid reportId) {
            await using AsyncServiceScope scope = provider.CreateAsyncScope();
            return await scope.ServiceProvider.GetRequiredService<IWeeklyAnalysisPushEligibility>()
                .CheckAsync(user.Id, reportId, CancellationToken.None);
        }

        Assert.Equal(WeeklyAnalysisPushDecision.Defer(clock.Now.AddHours(9)), await CheckAsync(id));
        clock.Now = clock.Now.AddHours(9);
        Assert.Equal(WeeklyAnalysisPushDecision.Send, await CheckAsync(id));
        Assert.Equal(WeeklyAnalysisPushDecision.Skip, await CheckAsync(Guid.NewGuid()));
        clock.Now = clock.Now.AddHours(12);
        Assert.Equal(WeeklyAnalysisPushDecision.Defer(clock.Now.AddHours(12)), await CheckAsync(id));
        user.RecordPrivacyConsent(PrivacyConsentPurpose.WeeklyNutritionAnalysis, granted: false,
            PrivacyNoticeVersions.WeeklyNutritionAnalysis, clock.Now);
        await db.SaveChangesAsync();
        clock.Now = clock.Now.AddHours(12);
        Assert.Equal(WeeklyAnalysisPushDecision.Skip, await CheckAsync(id));
    }

    private static async Task EnableWeeklyPushAsync(FoodDiaryDbContext db, User user) {
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true, WeeklyAnalysisPushEnabled: true));
        // Synthetic subscriptions exercise the audience projection without calling a provider.
        const string point = "BGsX0fLhLEJH-Lzm5WOkQPJ3A32BLeszoPShOUXYmMKWT-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU";
        foreach (string device in new[] { "one", "two" }) {
            db.Set<WebPushSubscription>().Add(WebPushSubscription.Create(user.Id, "https://example.invalid/" + device,
                point, "AAECAwQFBgcICQoLDA0ODw"));
        }
        await db.SaveChangesAsync();
    }

    [RequiresDockerFact]
    public async Task Notification_PaidReportCompletedAt0917IsDueImmediatelyWithoutPushOptIn() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, _) = await SeedDiaryAsync(db);
        var clock = new Clock(Monday.AddDays(7).AddHours(9).AddMinutes(17));
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: WeeklyClient());
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, user, Week)).WeekId);
        Assert.True(await ProcessAsync(provider));
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        WeeklyAnalysisDelivery delivery = scope.ServiceProvider.GetRequiredService<WeeklyAnalysisDelivery>();
        Assert.Equal(id, Assert.Single(await delivery.DueAsync(afterUtc: null, Guid.Empty, CancellationToken.None)).ReportId);
        INotificationWriter writer = scope.ServiceProvider.GetRequiredService<INotificationWriter>();
        Assert.True(await delivery.DeliverAsync(user.Id, id, writer.AddAsync, CancellationToken.None));
        Assert.Equal("{}", (await db.Notifications.AsNoTracking().SingleAsync()).PayloadJson);
        Assert.Empty(await db.NotificationWebPushOutbox.AsNoTracking().ToListAsync());
    }

    [RequiresDockerFact]
    public async Task Notification_PaidReportIsReadyBeforeNineButNoticeWaitsForLocalMorning() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User user, _) = await SeedDiaryAsync(db);
        await EnableWeeklyPushAsync(db, user);
        var clock = new Clock(Monday.AddDays(7).AddHours(9).AddTicks(-10));
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: WeeklyClient());
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, user, Week)).WeekId);
        Assert.True(await ProcessAsync(provider));
        WeeklyNutritionAnalysis row = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync();
        Assert.Equal(AnalysisStatus.Completed, row.Status);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        WeeklyAnalysisDelivery delivery = scope.ServiceProvider.GetRequiredService<WeeklyAnalysisDelivery>();
        Assert.Empty(await delivery.DueAsync(afterUtc: null, Guid.Empty, CancellationToken.None));
        await using (AsyncServiceScope viewScope = provider.CreateAsyncScope()) {
            MarkWeeklyAnalysisViewedCommandHandler view = ActivatorUtilities.CreateInstance<MarkWeeklyAnalysisViewedCommandHandler>(
                viewScope.ServiceProvider, Substitute.For<ICurrentUserAccessService>());
            Assert.True((await view.Handle(new MarkWeeklyAnalysisViewedCommand(user.Id.Value, id), CancellationToken.None)).IsSuccess);
        }

        clock.Now = clock.Now.AddTicks(10);
        Assert.Equal(id, Assert.Single(await delivery.DueAsync(afterUtc: null, Guid.Empty, CancellationToken.None)).ReportId);
        INotificationWriter writer = scope.ServiceProvider.GetRequiredService<INotificationWriter>();
        Assert.True(await delivery.DeliverAsync(user.Id, id, writer.AddAsync, CancellationToken.None));
        Assert.Single(await db.Notifications.AsNoTracking().ToListAsync());
        Assert.Empty(await db.NotificationWebPushOutbox.AsNoTracking().ToListAsync());
        await using AsyncServiceScope check = provider.CreateAsyncScope();
        Assert.Equal(WeeklyAnalysisPushDecision.Skip, await check.ServiceProvider.GetRequiredService<IWeeklyAnalysisPushEligibility>()
            .CheckAsync(user.Id, id, CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task OwnerRead_OnlyWaitsForAnEligibleUnreservedWeekAndKeepsErasureFinal() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        User owner = Enroll();
        owner.SetManualPremiumGrant(Monday.AddDays(7), "Access at close");
        db.Users.Add(owner);
        await db.SaveChangesAsync();
        var clock = new Clock(Monday.AddDays(7).AddHours(10));
        IWeeklyAnalysisClient client = WeeklyClient();
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: client);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        GetWeeklyAnalysesQueryHandler history = ActivatorUtilities.CreateInstance<GetWeeklyAnalysesQueryHandler>(scope.ServiceProvider);
        var query = new GetWeeklyAnalysesQuery(owner.Id.Value, Week, Before: null);
        CancellationToken token = CancellationToken.None;

        AnalysisHistory before = (await history.Handle(query, token)).Value;
        Assert.Equal("premium_required", before.Availability);
        Assert.True(before.ExpectingReport);
        Assert.Null(before.Selected);
        Assert.Empty(await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().ToListAsync(token));

        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, owner, Week)).WeekId);
        AnalysisHistory pending = (await history.Handle(query, token)).Value;
        Assert.False(pending.ExpectingReport);
        Assert.Equal("pending", pending.Selected!.Status);
        Assert.True(await ProcessAsync(provider));
        AnalysisHistory insufficient = (await history.Handle(query, token)).Value;
        Assert.Equal("insufficient", insufficient.Selected!.Status);
        Assert.Equal(0, insufficient.Selected.LoggedDays);
        Assert.Equal(0, Assert.Single(insufficient.Weeks).ComparableDays);

        DeleteWeeklyAnalysisCommandHandler erase = ActivatorUtilities.CreateInstance<DeleteWeeklyAnalysisCommandHandler>(scope.ServiceProvider);
        Assert.True((await erase.Handle(new DeleteWeeklyAnalysisCommand(owner.Id.Value, id), token)).IsSuccess);
        AnalysisHistory erased = (await history.Handle(query, token)).Value;
        Assert.False(erased.ExpectingReport);
        Assert.Null(erased.Selected);
        Assert.Empty(erased.Weeks);
        await client.DidNotReceiveWithAnyArgs().SendWeeklyAsync(default!, default!, default!, default);
    }

    [RequiresDockerFact]
    public async Task OwnerRead_CurrentSetupTracksGrantExpiryWithoutReservingAReport() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        User owner = Enroll();
        DateTime expiry = Monday.AddDays(10);
        owner.SetManualPremiumGrant(expiry, "Report setup");
        db.Users.Add(owner);
        await db.SaveChangesAsync();
        var clock = new Clock(expiry.AddMinutes(-1));
        await using ServiceProvider provider = CreateServices(db, clock);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        GetWeeklyAnalysesQueryHandler history = ActivatorUtilities.CreateInstance<GetWeeklyAnalysesQueryHandler>(scope.ServiceProvider);
        var query = new GetWeeklyAnalysesQuery(owner.Id.Value, Week, Before: null);
        AnalysisHistory before = (await history.Handle(query, CancellationToken.None)).Value;
        Assert.Equal("available", before.Availability);
        Assert.Null(before.Selected);

        clock.Now = expiry;
        AnalysisHistory after = (await history.Handle(query, CancellationToken.None)).Value;
        Assert.Equal("premium_required", after.Availability);
        Assert.Null(after.Selected);
        Assert.Empty(await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().ToListAsync());
    }

    [RequiresDockerFact]
    public async Task OwnerRead_ExpiredTrialIsPrivateAndChangingDiaryOnlyMarksOriginalAsStale() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User owner, _) = await SeedDiaryAsync(db, trial: true);
        User other = Enroll();
        db.Users.Add(other);
        await db.SaveChangesAsync();
        var clock = new Clock(Monday.AddDays(8));
        IWeeklyAnalysisClient client = WeeklyClient();
        await using ServiceProvider provider = CreateServices(db, clock, weeklyClient: client);
        Guid id = Assert.IsType<Guid>((await ReserveAsync(provider, owner, Week)).TrialId);
        Assert.True(await ProcessAsync(provider));
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        GetWeeklyAnalysisQueryHandler read = ActivatorUtilities.CreateInstance<GetWeeklyAnalysisQueryHandler>(scope.ServiceProvider, access);
        GetWeeklyAnalysesQueryHandler history = ActivatorUtilities.CreateInstance<GetWeeklyAnalysesQueryHandler>(scope.ServiceProvider, access);
        MarkWeeklyAnalysisViewedCommandHandler view = ActivatorUtilities.CreateInstance<MarkWeeklyAnalysisViewedCommandHandler>(scope.ServiceProvider, access);
        CancellationToken token = CancellationToken.None;
        AnalysisHistory page = (await history.Handle(new GetWeeklyAnalysesQuery(owner.Id.Value, Week, Before: null), token)).Value;
        Assert.Equal("premium_required", page.Availability);
        Assert.Equal(id, page.Trial!.Id);
        Assert.Equal(6, page.TrialLoggedDays);
        Assert.Empty(page.Weeks);
        Assert.False(page.Trial.Viewed);
        Assert.True((await read.Handle(new GetWeeklyAnalysisQuery(other.Id.Value, id), token)).IsFailure);
        Assert.True((await view.Handle(new MarkWeeklyAnalysisViewedCommand(other.Id.Value, id), token)).IsFailure);
        var request = new GetWeeklyAnalysisQuery(owner.Id.Value, id);
        AnalysisReport first = (await read.Handle(request, token)).Value;
        Assert.False(first.DiaryChanged);
        Assert.False(first.Period.Viewed);
        Assert.NotEmpty(first.Comparisons);
        Assert.NotNull(first.Focus);

        var mark = new MarkWeeklyAnalysisViewedCommand(owner.Id.Value, id);
        DateTime viewed = clock.Now;
        Assert.True((await view.Handle(mark, token)).IsSuccess);
        clock.Now = clock.Now.AddDays(2);
        Assert.True((await view.Handle(mark, token)).IsSuccess);
        Assert.Equal(viewed, (await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync(token)).ViewedAtUtc);
        using IDisposable change = DomainTime.Override(new Clock(Monday.AddDays(4)));
        owner.UpdateGoals(new UserGoalUpdate(DailyCalorieTarget: 2300));
        await db.SaveChangesAsync(token);
        AnalysisReport changed = (await read.Handle(request, token)).Value;
        Assert.True(changed.DiaryChanged);
        Assert.True(changed.Period.Viewed);
        Assert.Equal(first.Summary, changed.Summary);
        DeleteWeeklyAnalysisCommandHandler erase = ActivatorUtilities.CreateInstance<DeleteWeeklyAnalysisCommandHandler>(scope.ServiceProvider, access);
        Assert.True((await erase.Handle(new DeleteWeeklyAnalysisCommand(other.Id.Value, id), token)).IsFailure);
        var deletion = new DeleteWeeklyAnalysisCommand(owner.Id.Value, id);
        Assert.True((await erase.Handle(deletion, token)).IsSuccess);
        Assert.True((await erase.Handle(deletion, token)).IsSuccess);
        Assert.True((await read.Handle(request, token)).IsFailure);
        Assert.Null((await history.Handle(new GetWeeklyAnalysesQuery(owner.Id.Value, Week, Before: null), token)).Value.Trial);
        await ReserveAsync(provider, owner, Week);
        WeeklyNutritionAnalysis erased = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync(token);
        Assert.Equal(AnalysisStatus.Cancelled, erased.Status);
        Assert.Null(erased.FactsJson);
        Assert.Null(erased.DataVersion);
        Assert.Null(erased.VerifiedResultJson);
        Assert.Null(erased.NextAttemptAtUtc);
        await client.ReceivedWithAnyArgs(1).SendWeeklyAsync(default!, default!, default!, default);
    }

    [RequiresDockerFact]
    public async Task OwnerRead_BodyMeasurementsUseTheSameSnapshotAndNeverEnterTheSavedOrProviderReport() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        (User owner, _) = await SeedDiaryAsync(db);
        var clock = new Clock(Monday.AddDays(8));
        IWeeklyAnalysisClient client = WeeklyClient();
        db.Add(owner.StartWeightGoal(68.37, 75.63, Monday));
        db.Add(owner.StartWaistGoal(79.41, 83.97, Monday));
        var latest = WeightEntry.Create(owner.Id, Monday.AddDays(6), 74.51);
        db.WeightEntries.AddRange(WeightEntry.Create(owner.Id, Monday.AddDays(-21), 75.63), latest,
            WeightEntry.Create(owner.Id, Monday.AddDays(7), 73.12));
        db.WaistEntries.Add(WaistEntry.Create(owner.Id, Monday, 83.97));
        await db.SaveChangesAsync();
        await using ServiceProvider worker = CreateServices(db, clock, weeklyClient: client);
        Guid id = Assert.IsType<Guid>((await ReserveAsync(worker, owner, Week)).WeekId);
        Assert.True(await ProcessAsync(worker));
        WeeklyNutritionAnalysis saved = await db.Set<WeeklyNutritionAnalysis>().AsNoTracking().SingleAsync(row => row.Id == id);
        Assert.Equal(AnalysisStatus.Completed, saved.Status);
        await client.Received(1).CountWeeklyAsync(Arg.Any<string>(), Arg.Is<string>(body => HasNoBodyMetrics(body)), Arg.Any<string>(), Arg.Any<CancellationToken>());
        await client.Received(1).SendWeeklyAsync(Arg.Any<string>(), Arg.Is<string>(body => HasNoBodyMetrics(body)), Arg.Any<string>(), Arg.Any<CancellationToken>());
        Assert.True(HasNoBodyMetrics(saved.FactsJson!));
        Assert.True(HasNoBodyMetrics(saved.VerifiedResultJson!));

        await using ServiceProvider reader = CreateServices(db, clock, beforeGoals: async token => {
            latest.Update(weight: 74.32);
            await db.SaveChangesAsync(token);
        }, weeklyClient: client);
        await using AsyncServiceScope scope = reader.CreateAsyncScope();
        GetWeeklyAnalysisQueryHandler handler = ActivatorUtilities.CreateInstance<GetWeeklyAnalysisQueryHandler>(scope.ServiceProvider);
        var query = new GetWeeklyAnalysisQuery(owner.Id.Value, id);
        AnalysisReport first = (await handler.Handle(query, CancellationToken.None)).Value;
        Assert.False(first.DiaryChanged);
        Assert.Equal(74.51, first.BodyTrend!.Weight!.LatestValue);
        Assert.Equal(-1.12, first.BodyTrend.Weight.Change);
        Assert.Equal(68.37, first.BodyTrend.Weight.Target);
        Assert.Equal(83.97, first.BodyTrend.Waist!.LatestValue);
        Assert.Equal(79.41, first.BodyTrend.Waist.Target);
        Assert.Null(first.BodyTrend.Waist.Change);

        AnalysisReport refreshed = (await handler.Handle(query, CancellationToken.None)).Value;
        Assert.False(refreshed.DiaryChanged);
        Assert.Equal(74.32, refreshed.BodyTrend!.Weight!.LatestValue);
        Assert.Equal(first.Summary, refreshed.Summary);
        await client.ReceivedWithAnyArgs(1).SendWeeklyAsync(default!, default!, default!, default);
    }

    private static bool HasNoBodyMetrics(string body) =>
        !body.Contains("weight", StringComparison.OrdinalIgnoreCase) && !body.Contains("waist", StringComparison.OrdinalIgnoreCase) &&
        !body.Contains("68.37", StringComparison.Ordinal) && !body.Contains("79.41", StringComparison.Ordinal) &&
        !body.Contains("74.51", StringComparison.Ordinal) && !body.Contains("83.97", StringComparison.Ordinal);

    [RequiresDockerFact]
    public async Task OwnerRead_HistoryIsBoundedAndSelectedWeekIsIndependentOfCursor() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        User owner = Enroll();
        owner.SetManualPremiumGrant(Monday.AddDays(84), "History");
        db.Users.Add(owner);
        await db.SaveChangesAsync();
        var clock = new Clock(Monday.AddDays(85));
        await using ServiceProvider provider = CreateServices(db, clock, Monday);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        // Two recent closes and two historical closes per tick. Cover a full rotation.
        for (int tick = 0; tick < 6; tick++) {
            await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisScheduler>().RunAsync(CancellationToken.None);
            clock.Now = clock.Now.AddMinutes(5);
        }
        GetWeeklyAnalysesQueryHandler history = ActivatorUtilities.CreateInstance<GetWeeklyAnalysesQueryHandler>(
            scope.ServiceProvider, Substitute.For<ICurrentUserAccessService>());
        var request = new GetWeeklyAnalysesQuery(owner.Id.Value, Week, Before: null);
        AnalysisHistory first = (await history.Handle(request, CancellationToken.None)).Value;
        Assert.Equal(10, first.Weeks.Count);
        Assert.Equal(Week, first.Selected!.LocalStart);
        Assert.NotNull(first.NextBefore);
        AnalysisHistory second = (await history.Handle(request with { Before = first.NextBefore }, CancellationToken.None)).Value;
        Assert.Equal(2, second.Weeks.Count);
        Assert.Null(second.NextBefore);
        Assert.Equal(12, first.Weeks.Concat(second.Weeks).Select(item => item.Id).Distinct().Count());
    }

    private static IWeeklyAnalysisClient WeeklyClient() {
        IWeeklyAnalysisClient client = Substitute.For<IWeeklyAnalysisClient>();
        client.WeeklyModel.Returns("test-model");
        client.CountWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(InputTokens: 3700));
        client.SendWeeklyAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new WeeklyProviderResponse(Output: Reply, Usage: AiTokenUsage.FromCounts(3700, 580, 4280)));
        return client;
    }

    private static async Task<bool> ProcessAsync(ServiceProvider provider) {
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisProcessor>().ProcessOneAsync(CancellationToken.None);
    }

    private static async Task RecoverAsync(ServiceProvider provider) {
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<WeeklyAnalysisProcessor>().RecoverAsync(CancellationToken.None);
    }

    private const string Reply = """
            {"status":"complete","quality":[],"summaryFactId":"f1","strengths":[],"observations":[],"recommendations":[],
            "weeklyFocus":{"action":"log","targetDays":null,"factId":"f1"}}
            """;

    private static async Task<WeeklyReportOutcome> GenerateAsync(ServiceProvider provider, User owner, Guid id) {
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<ISender>()
            .Send(new GenerateWeeklyReportCommand(owner.Id.Value, id, 1), CancellationToken.None);
    }

    private static async Task<(User User, Meal[] Meals)> SeedDiaryAsync(FoodDiaryDbContext db, bool trial = false,
        DateTime? diaryStart = null) {
        DateTime start = diaryStart ?? Monday;
        User user = Enroll();
        if (trial) {
            user.StartPremiumTrial(start, TimeSpan.FromDays(7));
        } else {
            user.SetManualPremiumGrant(Monday.AddDays(7), "Access at close");
        }
        using (DomainTime.Override(new Clock(start))) {
            user.UpdateGoals(new UserGoalUpdate(DailyCalorieTarget: 2000));
        }
        db.Users.Add(user);
        Meal[] meals = [.. Enumerable.Range(0, 12).Select(i => Meal.Create(user.Id, start.AddDays(i / 2).AddHours(8 + (8 * (i % 2)))))];
        foreach (Meal meal in meals) {
            meal.ApplyNutrition(new MealNutritionUpdate(500, 20, 25, 40, 5, 0, IsAutoCalculated: false));
        }
        db.Meals.AddRange(meals);
        await db.SaveChangesAsync();

        return (user, meals);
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

    private static ServiceProvider CreateServices(FoodDiaryDbContext context, Clock clock, DateTime? enabled = null,
        Func<CancellationToken, Task>? beforeGoals = null, IWeeklyAnalysisClient? weeklyClient = null,
        WeeklyAnalysisOptions? rollout = null, AssistantOptions? pilot = null, IAssistantClient? assistantClient = null) {
        var services = new ServiceCollection();
        services.AddSingleton<TimeProvider>(clock);
        services.AddInfrastructure(new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?>(StringComparer.Ordinal) {
                ["ConnectionStrings:DefaultConnection"] = context.Database.GetConnectionString(),
            }).Build());
        services.AddMealsPersistence();
        services.AddBodyMetricsModule();
        services.AddNotificationsModule().AddNotificationsPersistence();
        services.AddAiPromptTemplatesModule().AddAiModule().AddAiProvider(new ConfigurationBuilder().Build());
        services.AddUsersPersistence().AddWeeklyAnalysisPersistence(rollout ?? new WeeklyAnalysisOptions {
            AllEligibleUsers = true,
            AllEligibleFromUtc = new DateTimeOffset(enabled ?? Monday.AddDays(-14)),
            SchedulerEnabled = true,
            ProcessingEnabled = true,
            NotificationEnabled = true,
            EnabledFromUtc = new DateTimeOffset(enabled ?? Monday.AddDays(-14)),
        });
        if (pilot is not null && assistantClient is not null) {
            services.AddReadModelComposition();
            services.AddFeatureRolloutsModule();
            services.AddSingleton(pilot).AddWeeklyCheckInModule();
            services.Replace(ServiceDescriptor.Singleton(assistantClient));
        }
        if (weeklyClient is not null) {
            services.Replace(ServiceDescriptor.Singleton(weeklyClient));
        }
        if (beforeGoals is not null) {
            services.AddScoped<IUserDailyGoalsReadService>(provider =>
                new InterleavingGoals(provider.GetRequiredService<UserProfileProjectionService>(), beforeGoals));
        }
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
    private sealed class InterleavingGoals(IUserDailyGoalsReadService inner, Func<CancellationToken, Task> edit)
        : IUserDailyGoalsReadService {
        private bool _edited;

        public async Task<IReadOnlyDictionary<DateOnly, UserDailyGoals>> GetDailyGoalsAsync(UserId userId,
            IReadOnlyCollection<DateOnly> dates, CancellationToken cancellationToken) {
            if (!_edited) {
                _edited = true;
                await edit(cancellationToken);
            }
            return await inner.GetDailyGoalsAsync(userId, dates, cancellationToken);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class Clock(DateTime now) : TimeProvider {
        public DateTime Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => new(Now);
    }
}
