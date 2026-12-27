using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class MigrationSafetyIntegrationTests {
    [RequiresDockerFact]
    public async Task WeeklyAnalysis_UpgradeRollbackAndReapplyPreserveExistingAccountWithoutOptingInAsync() {
        const string previous = "20261225232644_AddLessonCategoryDefinitions";
        const string consent = "20261227042128_AddWeeklyAnalysisConsent";
        const string push = "20261227170441_AddWeeklyAnalysisPushPreference";
        await using FoodDiaryDbContext db = await CreateBaselineDatabaseAsync();
        IMigrator migrator = db.GetService<IMigrator>();
        await migrator.MigrateAsync(previous);
        var user = User.Create("weekly-migration@example.test", "hash");
        await InitialBaselineUserFixture.InsertAccountsAsync(db, user);
        await db.Database.ExecuteSqlAsync($"""
            INSERT INTO "UserPreferences" ("Id", "Language", "CreatedOnUtc")
            VALUES ({user.Id.Value}, 'ru', {user.CreatedOnUtc})
            """);

        // Simulate a grant made between deploying consent storage and the history triggers.
        await migrator.MigrateAsync(consent);
        var grant = Guid.NewGuid();
        await db.Database.ExecuteSqlAsync($"""
            UPDATE "Users" SET "WeeklyAnalysisConsentId" = {grant} WHERE "Id" = {user.Id.Value}
            """);
        await migrator.MigrateAsync(push);
        Assert.True(await db.Database.SqlQuery<bool>($"""
            SELECT count(*) = 1 AS "Value" FROM "UserWeeklyAnalysisWindows"
            WHERE "UserId" = {user.Id.Value} AND "ConsentId" = {grant}
            """).SingleAsync());

        // Down is exercised only in an isolated migration database, never as an operational pause.
        await migrator.MigrateAsync(previous);
        Assert.True(await db.Database.SqlQuery<bool>($"""
            SELECT EXISTS (SELECT 1 FROM "Users" WHERE "Id" = {user.Id.Value})
                AND to_regclass('"WeeklyNutritionAnalyses"') IS NULL
                AND to_regclass('"UserWeeklyAnalysisWindows"') IS NULL
                AND to_regprocedure('fd_capture_analysis_access()') IS NULL
                AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                    AND column_name IN ('WeeklyAnalysisConsentId', 'WeeklyAnalysisNoticeVersion',
                        'WeeklyAnalysisAcceptedAtUtc', 'WeeklyAnalysisPushEnabled')) AS "Value"
            """).SingleAsync());
        await migrator.MigrateAsync(push);
        Assert.True(await db.Database.SqlQuery<bool>($"""
            SELECT p."Language" = 'ru' AND NOT p."WeeklyAnalysisPushEnabled" AND u."WeeklyAnalysisConsentId" IS NULL
                AND NOT EXISTS (SELECT 1 FROM "UserWeeklyAnalysisWindows" WHERE "UserId" = {user.Id.Value}) AS "Value"
            FROM "Users" u JOIN "UserPreferences" p ON p."Id" = u."Id" WHERE u."Id" = {user.Id.Value}
            """).SingleAsync());
    }
}
