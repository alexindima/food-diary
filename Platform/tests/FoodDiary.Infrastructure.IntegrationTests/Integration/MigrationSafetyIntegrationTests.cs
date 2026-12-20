using System.Data;
using System.Security.Cryptography;
using System.Data.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;
using Testcontainers.PostgreSql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed partial class MigrationSafetyIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private const string Baseline = "20261017130323_InitialBaseline";

    [RequiresDockerFact]
    public async Task DiaryGuardUpgrade_PreservesExistingContentAndAllowsNonLoginCatalogOwnerAsync() {
        const string previous = "20261212105622_EnforceSingleActiveDietologist";
        const string migration = "20261212132432_GuardDiaryOwnership";
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(previous);
        var source = User.CreateTelegram(987654, "hash");
        var catalog = User.CreateSystemContentOwner();
        await InitialBaselineUserFixture.InsertAccountsAsync(context, source, catalog);
        var retained = Product.Create(source.Id, "Before", MeasurementUnit.G, 100, 100, 130, 2, 1, 28, 4, 0);
        await InsertLegacyProductAsync(context, retained);
        source.RetireTelegramDiary(DateTime.UtcNow);
        int retired = await context.Users.Where(user => user.Id == source.Id)
            .ExecuteUpdateAsync(set => set
                .SetProperty(user => user.TelegramUserId, source.TelegramUserId)
                .SetProperty(user => user.TelegramLinkVerifiedForRecovery, source.TelegramLinkVerifiedForRecovery)
                .SetProperty(user => user.SecurityVersion, source.SecurityVersion)
                .SetProperty(user => user.IsActive, source.IsActive)
                .SetProperty(user => user.DeletedAt, source.DeletedAt));
        Assert.Equal(1, retired);

        await migrator.MigrateAsync(migration);
        await InsertLegacyProductAsync(context, Product.Create(catalog.Id, "Catalog", MeasurementUnit.G, 100, 100, 130, 2, 1, 28, 4, 0));
        var late = Product.Create(source.Id, "Late", MeasurementUnit.G, 100, 100, 130, 2, 1, 28, 4, 0);
        PostgresException conflict = await Assert.ThrowsAsync<PostgresException>(() => InsertLegacyProductAsync(context, late));
        Assert.Equal("FD001", conflict.SqlState);
        context.ChangeTracker.Clear();
        Assert.True(await context.Products.AnyAsync(product => product.Id == retained.Id));
        Assert.False(await context.Products.AnyAsync(product => product.Id == late.Id));

        await migrator.MigrateAsync(previous);
        await InsertLegacyProductAsync(context, late);
        await migrator.MigrateAsync(migration);
        Assert.True(await context.Products.AnyAsync(product => product.Id == late.Id));
    }

    [RequiresDockerFact]
    public async Task SingleDietologistUpgrade_RevokesOnlyAmbiguousAccessAndNeverRestoresItOnRollbackAsync() {
        const string previous = "20261212010324_DurableNotificationProgressAndBillingRetries";
        const string migration = "20261212105622_EnforceSingleActiveDietologist";
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(previous);
        var owner = User.Create("client@example.test", "hash");
        var other = User.Create("other@example.test", "hash");
        var first = User.Create("first@example.test", "hash");
        var second = User.Create("second@example.test", "hash");
        DateTime expires = DateTime.UtcNow.AddDays(1);
        var accepted = DietologistInvitation.Create(owner.Id, first.Email!, "first", expires, DietologistPermissions.AllEnabled);
        var duplicate = DietologistInvitation.Create(owner.Id, second.Email!, "second", expires, DietologistPermissions.AllEnabled);
        var pending = DietologistInvitation.Create(owner.Id, "next@example.test", "pending", expires, DietologistPermissions.AllEnabled);
        var single = DietologistInvitation.Create(other.Id, first.Email!, "single", expires, DietologistPermissions.AllEnabled);
        var historical = DietologistInvitation.Create(other.Id, second.Email!, "old", expires, DietologistPermissions.AllEnabled);
        accepted.Accept(first.Id);
        duplicate.Accept(second.Id);
        single.Accept(first.Id);
        historical.Accept(second.Id);
        historical.Revoke();
        await InitialBaselineUserFixture.InsertAccountsAsync(context, owner, other, first, second);
        context.AddRange(accepted, duplicate, pending, single, historical);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        Dictionary<DietologistInvitationId, DietologistInvitation> before = await ReadInvitationsAsync(context);

        await AssertFailedIndexCreationPreservesAccessAsync(context, migrator, migration);
        await migrator.MigrateAsync(migration);
        Dictionary<DietologistInvitationId, DietologistInvitation> after = await ReadInvitationsAsync(context);
        Assert.Equal(before.Count, after.Count);
        foreach (DietologistInvitation original in before.Values) {
            DietologistInvitation current = after[original.Id];
            if (original.Id == accepted.Id || original.Id == duplicate.Id) {
                Assert.Equal(DietologistInvitationStatus.Revoked, current.Status);
                Assert.NotNull(current.RevokedAtUtc);
                Assert.Equal(current.RevokedAtUtc, current.ModifiedOnUtc);
            } else {
                AssertSameInvitationStatus(original, current);
            }
            Assert.Equal(original.ClientUserId, current.ClientUserId);
            Assert.Equal(original.DietologistUserId, current.DietologistUserId);
            Assert.Equal(original.AcceptedAtUtc, current.AcceptedAtUtc);
            Assert.Equal(original.GetPermissions(), current.GetPermissions());
        }

        await migrator.MigrateAsync(previous);
        Assert.Equal(1, await context.DietologistInvitations.CountAsync(i => i.Status == DietologistInvitationStatus.Accepted));
        await migrator.MigrateAsync(migration);
        Dictionary<DietologistInvitationId, DietologistInvitation> reapplied = await ReadInvitationsAsync(context);
        Assert.Equal(after.Count, reapplied.Count);
        foreach (DietologistInvitation invitation in after.Values) {
            AssertSameInvitationStatus(invitation, reapplied[invitation.Id]);
        }
        PostgresException rejected = await Assert.ThrowsAsync<PostgresException>(() =>
            context.DietologistInvitations.Where(i => i.Id == historical.Id)
                .ExecuteUpdateAsync(update => update.SetProperty(i => i.Status, DietologistInvitationStatus.Accepted)));
        Assert.Equal(PostgresErrorCodes.UniqueViolation, rejected.SqlState);
        Assert.Equal("IX_DietologistInvitations_OneAcceptedPerClient", rejected.ConstraintName);
    }

    private static Task<Dictionary<DietologistInvitationId, DietologistInvitation>> ReadInvitationsAsync(FoodDiaryDbContext context) =>
        context.DietologistInvitations.AsNoTracking().ToDictionaryAsync(i => i.Id);

    private static async Task AssertFailedIndexCreationPreservesAccessAsync(FoodDiaryDbContext context, IMigrator migrator, string migration) {
        // Force the index creation to fail after the cleanup. Both operations must roll back together.
        await context.Database.ExecuteSqlRawAsync("""
            CREATE INDEX "IX_DietologistInvitations_OneAcceptedPerClient" ON "DietologistInvitations" ("Status")
            """);
        PostgresException failure = await Assert.ThrowsAsync<PostgresException>(() => migrator.MigrateAsync(migration));
        Assert.Equal(PostgresErrorCodes.DuplicateTable, failure.SqlState);
        Assert.DoesNotContain(migration, await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        Assert.Equal(3, await context.DietologistInvitations.CountAsync(i => i.Status == DietologistInvitationStatus.Accepted));
        await context.Database.ExecuteSqlRawAsync("""DROP INDEX "IX_DietologistInvitations_OneAcceptedPerClient" """);
    }

    private static void AssertSameInvitationStatus(DietologistInvitation expected, DietologistInvitation actual) {
        Assert.Equal(expected.Status, actual.Status);
        Assert.Equal(expected.RevokedAtUtc, actual.RevokedAtUtc);
        Assert.Equal(expected.ModifiedOnUtc, actual.ModifiedOnUtc);
    }

    [RequiresDockerFact]
    public async Task NotificationUpgrade_StartsExistingSessionsAtCutoverAndRetiresExhaustedAttemptsAsync() {
        const string previous = "20261208162815_ProductUnknownNutrients";
        const string migration = "20261212010324_DurableNotificationProgressAndBillingRetries";
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync(migration);
        DateTime start = DateTime.UtcNow.AddDays(-92);
        var user = User.Create("cutover@example.test", "hash");
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, start);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, start, 1, 16);
        var failed = BillingWebhookEvent.CreateReceived("Paddle", "evt_cutover", "transaction.completed",
            externalObjectId: null, start, "{}", "{}");
        failed.MarkFailed(start, "expired");
        await InitialBaselineUserFixture.InsertAccountsAsync(context, user);
        context.AddRange(plan, failed);
        await context.SaveChangesAsync();
        await SeedLegacyOccurrencesAsync(context, occurrence);
        context.ChangeTracker.Clear();

        await migrator.MigrateAsync(previous);
        await context.Database.ExecuteSqlAsync($"""
            UPDATE "BillingWebhookEvents" SET "AttemptCount" = {BillingWebhookEvent.MaximumAttempts}
            WHERE "Id" = {failed.Id}
            """);
        DateTime cutover = await context.Database.SqlQuery<DateTime>($"""SELECT CURRENT_TIMESTAMP AS "Value" """).SingleAsync();
        await migrator.MigrateAsync(migration);
        DateTime? processedThrough = await context.FastingOccurrences.Select(o => o.NotificationsProcessedThroughUtc).SingleAsync();
        Assert.True(processedThrough >= cutover);
        BillingWebhookEvent retired = await context.BillingWebhookEvents.AsNoTracking().SingleAsync();
        Assert.Equal(failed.Id, retired.Id);
        Assert.Equal(BillingWebhookEvent.MaximumAttempts, retired.AttemptCount);
        Assert.Null(retired.NextAttemptAtUtc);
    }

    [RequiresDockerFact]
    public async Task CleanDatabase_MigrateToLatest_AppliesBaselineAndReferenceData() {
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        Assert.Equal([Baseline], await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        Assert.Equal(context.Database.GetMigrations().Skip(1), await context.Database.GetPendingMigrationsAsync(), StringComparer.Ordinal);
        Assert.Equal(5, await context.Database.SqlQuery<int>($"""
            SELECT count(*)::integer AS "Value" FROM "Roles"
            """).SingleAsync());
        Assert.Equal(10, await context.Database.SqlQuery<int>($"""
            SELECT count(*)::integer AS "Value" FROM "DailyAdvices"
            """).SingleAsync());
        Assert.Equal(10, await context.Database.SqlQuery<int>($"""
            SELECT count(*)::integer AS "Value" FROM "EmailTemplates"
            """).SingleAsync());
        Assert.Equal(14, await context.Database.SqlQuery<int>($"""
            SELECT count(*)::integer AS "Value" FROM "AchievementDefinitions"
            """).SingleAsync());
        Assert.True(await context.Database.SqlQuery<bool>($"""
            SELECT "NotBeforeUtc" > NOW() + INTERVAL '4 minutes' AS "Value" FROM "TelegramAssertionPolicies"
            """).SingleAsync());
        // The script validates columns, constraints, indexes, sequences and extensions.
        await AdoptAsync(context);
        await context.Database.MigrateAsync();
        Assert.Equal(context.Database.GetMigrations(), await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        Assert.Empty(await context.Database.GetPendingMigrationsAsync());
        Assert.False(context.Database.HasPendingModelChanges());
    }

    [RequiresDockerFact]
    public async Task BillingCancellationSchema_UpgradeAddsUserActivityAndManualPremiumWithoutChangingExistingUsers() {
        const string activityMigration = "20261108141136_AddUserForegroundActivity";
        const string premiumMigration = "20261109022333_AddManualPremiumGrant";
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync("20261108115006_AddBillingCancellationTelegramDelivery");
        Assert.False(await context.Database.SqlQuery<bool>($"""
            SELECT to_regclass('"UserActivities"') IS NOT NULL AS "Value"
            """).SingleAsync());
        string[] appliedBefore = [.. await context.Database.GetAppliedMigrationsAsync()];
        UserId userId = await InitialBaselineUserFixture.InsertAsync(context, "activity-upgrade@example.com", "ru");

        await migrator.MigrateAsync(activityMigration);

        Assert.Equal([.. appliedBefore, activityMigration], await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        Assert.Equal(0, await context.Database.SqlQuery<int>($"""
            SELECT count(*)::integer AS "Value" FROM "UserActivities"
            """).SingleAsync());
        Assert.Equal("ru", await context.Database.SqlQuery<string>($"""
            SELECT "Language" AS "Value" FROM "UserPreferences" WHERE "Id" = {userId.Value}
            """).SingleAsync());

        await migrator.MigrateAsync(premiumMigration);

        Assert.Equal([.. appliedBefore, activityMigration, premiumMigration], await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        var preservedUser = await context.Users.AsNoTracking().Where(user => user.Id == userId)
            .Select(user => new { user.Preferences.Language, user.ManualPremiumEndsAtUtc, user.ManualPremiumReason }).SingleAsync();
        Assert.Equal("ru", preservedUser.Language);
        Assert.Null(preservedUser.ManualPremiumEndsAtUtc);
        Assert.Null(preservedUser.ManualPremiumReason);
    }

    [RequiresDockerFact]
    public async Task TelegramTrialRedemptions_UpgradeSeedsPreviouslyUsedLinkedIdentities() {
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        IMigrator migrator = context.GetService<IMigrator>();
        await migrator.MigrateAsync("20261109022333_AddManualPremiumGrant");
        UserId used = await InitialBaselineUserFixture.InsertAsync(context, "telegram-used-trial@example.com", "en");
        UserId unused = await InitialBaselineUserFixture.InsertAsync(context, "telegram-unused-trial@example.com", "en");
        UserId emailTrial = await InitialBaselineUserFixture.InsertAsync(context, "email-trial-linked-later@example.com", "en");
        const long usedTelegramId = 1012345L;
        const long unusedTelegramId = 1012346L;
        const long emailTrialTelegramId = 1012347L;
        await context.Database.ExecuteSqlAsync($"""
            UPDATE "Users" SET "TelegramUserId" = {usedTelegramId}, "TelegramLinkVerifiedForRecovery" = TRUE, "Email" = NULL,
                "HasPassword" = FALSE, "PremiumTrialStartedAtUtc" = CURRENT_TIMESTAMP - INTERVAL '8 days',
                "PremiumTrialEndsAtUtc" = CURRENT_TIMESTAMP - INTERVAL '1 day' WHERE "Id" = {used.Value};
            UPDATE "Users" SET "TelegramUserId" = {unusedTelegramId}, "TelegramLinkVerifiedForRecovery" = TRUE,
                "Email" = NULL, "HasPassword" = FALSE WHERE "Id" = {unused.Value};
            UPDATE "Users" SET "TelegramUserId" = {emailTrialTelegramId}, "TelegramLinkVerifiedForRecovery" = TRUE,
                "PremiumTrialStartedAtUtc" = CURRENT_TIMESTAMP - INTERVAL '8 days',
                "PremiumTrialEndsAtUtc" = CURRENT_TIMESTAMP - INTERVAL '1 day' WHERE "Id" = {emailTrial.Value};
            """);

        await migrator.MigrateAsync("20261109123143_AddTelegramPremiumTrialRedemptions");

        Assert.Equal([usedTelegramId], await context.Database.SqlQuery<long>($"""
            SELECT "TelegramUserId" AS "Value" FROM "TelegramPremiumTrialRedemptions"
            """).ToListAsync());
        Assert.NotNull(await context.Users.Where(user => user.Id == used).Select(user => user.PremiumTrialEndsAtUtc).SingleAsync());
        Assert.False(context.Database.HasPendingModelChanges());
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task LegacyDatabase_AdoptionPreservesEveryApplicationRowAndIsRepeatable(bool hasRemovedSeedMarker) {
        await using FoodDiaryDbContext context = await CreateLegacyDatabaseAsync();
        if (hasRemovedSeedMarker) {
            await context.Database.ExecuteSqlRawAsync("""
                INSERT INTO "__EFMigrationsHistory" VALUES ('20260208133129_SeedEmailTemplates', '10.0.11');
                """);
        }
        UserId userId = await InitialBaselineUserFixture.InsertAsync(context, "baseline-preservation@example.com", "ru");
        await context.Database.ExecuteSqlRawAsync("""
            UPDATE "EmailTemplates" SET "HtmlBody" = '<p>Custom template / Свой шаблон</p>';
            INSERT INTO "ConsumedTelegramAssertions" ("Fingerprint", "ExpiresAtUtc")
                VALUES ('v2:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef', NOW() + INTERVAL '1 hour');
            """);
        string before = await ReadApplicationDataAsync(context);

        await AdoptAsync(context);
        await AdoptAsync(context);

        Assert.Equal(before, await ReadApplicationDataAsync(context));
        Assert.Equal([Baseline], await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        await context.Database.MigrateAsync();
        Assert.Empty(await context.Database.GetPendingMigrationsAsync());
        await AssertMigratedUserAsync(context, userId, "ru");
    }

    [RequiresDockerTheory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(true, true)]
    public async Task LegacyDatabase_IncompleteOrUnknownHistoryIsRejectedAtomically(bool unknownMigration, bool additionalMigration) {
        await using FoodDiaryDbContext context = await CreateLegacyDatabaseAsync();
        if (!additionalMigration) {
            await context.Database.ExecuteSqlRawAsync("""
                DELETE FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20260209005246_AddShoppingLists';
                """);
        }
        if (unknownMigration) {
            await context.Database.ExecuteSqlRawAsync("""
                INSERT INTO "__EFMigrationsHistory" VALUES ('20260209005246_UnknownMigration', '10.0.11');
                """);
        }
        string[] history = [.. await context.Database.GetAppliedMigrationsAsync()];
        string before = await ReadApplicationDataAsync(context);

        PostgresException failure = await Assert.ThrowsAsync<PostgresException>(() => AdoptAsync(context));

        Assert.Contains("Incomplete or unknown legacy migration history", failure.MessageText, StringComparison.Ordinal);
        Assert.Equal(history, await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        Assert.Equal(before, await ReadApplicationDataAsync(context));
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task LegacyCoexistingSchema_AdoptionPreservesEveryApplicationRowAndPrismaHistory(bool hasRemovedSeedMarker) {
        await using FoodDiaryDbContext context = await CreateLegacyDatabaseAsync();
        await ExecuteFixtureAsync(context, "LegacyCoexistingSchema.sql");
        if (hasRemovedSeedMarker) {
            await context.Database.ExecuteSqlRawAsync("""
                INSERT INTO "__EFMigrationsHistory" VALUES ('20260208133129_SeedEmailTemplates', '10.0.11');
                """);
        }
        UserId userId = await InitialBaselineUserFixture.InsertAsync(context, "coexisting-baseline@example.com");
        await context.Database.ExecuteSqlRawAsync("""
            INSERT INTO _prisma_migrations (id, checksum, migration_name)
                VALUES ('00000000-0000-0000-0000-000000000001', 'legacy-test-checksum', 'preserved_legacy_history');
            INSERT INTO mailrelay_suppressions (email, reason, source, created_at_utc, updated_at_utc)
                VALUES ('legacy-baseline@example.com', 'test fixture', 'test', NOW(), NOW());
            """);
        string before = await ReadApplicationDataAsync(context);

        await AdoptAsync(context);
        await AdoptAsync(context);

        // Adoption preserves every legacy row; later migrations intentionally add columns and backfill history.
        Assert.Equal(before, await ReadApplicationDataAsync(context));
        Assert.Equal([Baseline], await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        await context.Database.MigrateAsync();
        Assert.Equal(context.Database.GetMigrations(), await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        Assert.Empty(await context.Database.GetPendingMigrationsAsync());
        await AssertMigratedUserAsync(context, userId, "en");
    }

    [RequiresDockerTheory]
    [InlineData("DROP INDEX \"IX_BillingPayments_EffectiveOccurredAtUtc\";")]
    [InlineData("ALTER TABLE \"Users\" ALTER COLUMN \"HasPassword\" DROP NOT NULL;")]
    [InlineData("ALTER TABLE \"Food\" ALTER COLUMN name DROP NOT NULL;")]
    [InlineData("CREATE TABLE \"UnexpectedLegacyObject\" (id integer);")]
    [InlineData("DROP TABLE mailrelay_suppressions;")]
    public async Task LegacyCoexistingSchema_UnexpectedDriftIsRejectedAtomically(string driftSql) {
        await using FoodDiaryDbContext context = await CreateLegacyDatabaseAsync();
        await ExecuteFixtureAsync(context, "LegacyCoexistingSchema.sql");
        await context.Database.ExecuteSqlRawAsync(driftSql);
        string[] history = [.. await context.Database.GetAppliedMigrationsAsync()];
        string before = await ReadApplicationDataAsync(context);

        PostgresException failure = await Assert.ThrowsAsync<PostgresException>(() => AdoptAsync(context));

        Assert.Contains("Schema differs", failure.MessageText, StringComparison.Ordinal);
        Assert.Equal(history, await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        Assert.Equal(before, await ReadApplicationDataAsync(context));
    }

    [RequiresDockerFact]
    public async Task NativeBaseline_CoexistingSchemaRetainsItsOriginalExpressionForms() {
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        await ExecuteFixtureAsync(context, "LegacyCoexistingSchema.sql");
        string before = await ReadApplicationDataAsync(context);

        await AdoptAsync(context);

        Assert.Equal(before, await ReadApplicationDataAsync(context));
        Assert.Equal([Baseline], await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        Assert.Equal(context.Database.GetMigrations().Skip(1), await context.Database.GetPendingMigrationsAsync(), StringComparer.Ordinal);
    }

    [RequiresDockerTheory]
    [InlineData("DROP INDEX \"IX_BillingPayments_EffectiveOccurredAtUtc\";")]
    [InlineData("ALTER TABLE \"FastingCheckIns\" DROP CONSTRAINT \"FK_FastingCheckIns_Users_UserId\";")]
    [InlineData("ALTER TABLE \"Users\" ALTER COLUMN \"HasPassword\" DROP NOT NULL;")]
    public async Task LegacyDatabase_SchemaDriftIsRejectedWithoutChangingHistory(string driftSql) {
        await using FoodDiaryDbContext context = await CreateLegacyDatabaseAsync();
        await context.Database.ExecuteSqlRawAsync(driftSql);
        string[] history = [.. await context.Database.GetAppliedMigrationsAsync()];

        PostgresException failure = await Assert.ThrowsAsync<PostgresException>(() => AdoptAsync(context));

        Assert.Contains("Schema differs", failure.MessageText, StringComparison.Ordinal);
        Assert.Equal(history, await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Postgres18_AdoptionPreservesRowsAndStillRejectsNullabilityDrift(bool hasCoexistingSchema) {
        await using PostgreSqlContainer postgres = new PostgreSqlBuilder("postgres:18-alpine")
            .WithDatabase("fooddiary_baseline")
            .WithUsername("postgres")
            .WithPassword(Convert.ToHexString(RandomNumberGenerator.GetBytes(32)))
            .WithPortBinding(5432, assignRandomHostPort: true)
            .Build();
        await postgres.StartAsync();
        await using FoodDiaryDbContext context = databaseFixture.CreateDbContext(postgres.GetConnectionString());
        await ExecuteFixtureAsync(context, "PreBaseline.sql");
        if (hasCoexistingSchema) {
            await ExecuteFixtureAsync(context, "LegacyCoexistingSchema.sql");
        }
        string before = await ReadApplicationDataAsync(context);

        await AdoptAsync(context);

        Assert.Equal(before, await ReadApplicationDataAsync(context));
        Assert.Equal([Baseline], await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        await context.Database.ExecuteSqlRawAsync("ALTER TABLE \"Users\" ALTER COLUMN \"HasPassword\" DROP NOT NULL;");

        PostgresException failure = await Assert.ThrowsAsync<PostgresException>(() => AdoptAsync(context));

        Assert.Contains("Schema differs", failure.MessageText, StringComparison.Ordinal);
        Assert.Equal([Baseline], await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
    }

    [RequiresDockerFact]
    public async Task LegacyDatabase_OrdinaryUpdateRequiresExplicitAdoption() {
        await using FoodDiaryDbContext context = await CreateLegacyDatabaseAsync();
        string before = await ReadApplicationDataAsync(context);
        string[] history = [.. await context.Database.GetAppliedMigrationsAsync()];

        PostgresException failure = await Assert.ThrowsAsync<PostgresException>(() => context.Database.MigrateAsync());

        Assert.Contains("Adopt-InitialBaseline.sql", failure.MessageText, StringComparison.Ordinal);
        Assert.Equal(history, await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
        Assert.Equal(before, await ReadApplicationDataAsync(context));
    }

    [RequiresDockerFact]
    public async Task BaselineRollback_IsRejectedWithoutDroppingApplicationTables() {
        await using FoodDiaryDbContext context = await CreateBaselineDatabaseAsync();
        string before = await ReadApplicationDataAsync(context);

        await Assert.ThrowsAsync<NotSupportedException>(() => context.GetService<IMigrator>().MigrateAsync("0"));

        Assert.Equal(before, await ReadApplicationDataAsync(context));
        Assert.Equal([Baseline], await context.Database.GetAppliedMigrationsAsync(), StringComparer.Ordinal);
    }

    [RequiresDockerFact]
    public async Task CleanDatabase_ReferenceContentMatchesTheFrozenLegacyDatabase() {
        await using FoodDiaryDbContext legacy = await CreateLegacyDatabaseAsync();
        await using FoodDiaryDbContext fresh = await CreateBaselineDatabaseAsync();

        Assert.Equal(await ReadReferenceContentAsync(legacy), await ReadReferenceContentAsync(fresh), StringComparer.Ordinal);
    }

    [RequiresDockerFact]
    public async Task IdempotentScript_PreservesReferenceContentAndCanRunTwice() {
        await using FoodDiaryDbContext context = databaseFixture.CreateDbContext(await databaseFixture.CreateIsolatedDatabaseAsync());
        string script = context.GetService<IMigrator>().GenerateScript(toMigration: Baseline, options: MigrationsSqlGenerationOptions.Idempotent);

        await ExecuteSqlAsync(context, script);
        string before = await ReadApplicationDataAsync(context);
        await ExecuteSqlAsync(context, script);

        Assert.Equal(before, await ReadApplicationDataAsync(context));
        await using FoodDiaryDbContext legacy = await CreateLegacyDatabaseAsync();
        Assert.Equal(await ReadReferenceContentAsync(legacy), await ReadReferenceContentAsync(context), StringComparer.Ordinal);
        await AdoptAsync(context);
    }

    private static async Task AssertMigratedUserAsync(FoodDiaryDbContext context, UserId userId, string language) {
        User user = await context.Users.AsNoTracking().Include(item => item.NutritionProfile.GoalHistory)
            .SingleAsync(item => item.Id == userId);
        UserGoalRevision baseline = Assert.Single(user.NutritionProfile.GoalHistory);
        Assert.Multiple(
            () => Assert.Equal(language, user.Language),
            () => Assert.Equal(0, user.NutritionProfile.GoalRevision),
            () => Assert.Equal(userId, baseline.UserId),
            () => Assert.Equal(0, baseline.Revision),
            () => Assert.Equal(DateOnly.MinValue, baseline.EffectiveFrom),
            () => Assert.Equal(user.NutritionProfile.GetDailyGoals(), baseline.ToDailyGoals()));
    }

    private static async Task<string[]> ReadReferenceContentAsync(FoodDiaryDbContext context) {
        // Installation-time audit timestamps vary; reference identities and all content must match.
        const string query = """
            SELECT jsonb_build_object('table', 'advice', 'row', to_jsonb(t))::text AS "Value" FROM "DailyAdvices" t
            UNION ALL SELECT jsonb_build_object('table', 'template', 'row', to_jsonb(t) - 'CreatedOnUtc' - 'ModifiedOnUtc')::text FROM "EmailTemplates" t
            UNION ALL SELECT jsonb_build_object('table', 'achievement', 'row', to_jsonb(t) - 'CreatedOnUtc')::text FROM "AchievementDefinitions" t
            UNION ALL SELECT jsonb_build_object('table', 'role', 'row', to_jsonb(t) - 'CreatedOnUtc')::text FROM "Roles" t
            """;
        return await context.Database.SqlQueryRaw<string>(query).OrderBy(value => value).ToArrayAsync();
    }

    [Fact]
    public void MigrationTypes_AreExcludedFromCodeCoverage() {
        Type[] types = [.. typeof(FoodDiaryDbContext).Assembly.GetTypes()
            .Where(type => typeof(Migration).IsAssignableFrom(type) || typeof(ModelSnapshot).IsAssignableFrom(type))];
        Assert.NotEmpty(types);
        Assert.All(types, type => Assert.True(Attribute.IsDefined(type, typeof(ExcludeFromCodeCoverageAttribute))));
    }

    private async Task<FoodDiaryDbContext> CreateLegacyDatabaseAsync() {
        FoodDiaryDbContext context = databaseFixture.CreateDbContext(await databaseFixture.CreateIsolatedDatabaseAsync());
        try {
            await context.Database.OpenConnectionAsync();
            await ExecuteFixtureAsync(context, "PreBaseline.sql");
            return context;
        } catch {
            await context.DisposeAsync();
            throw;
        }
    }

    // The historical diary trigger predates the measurement revision column.
    private static Task InsertLegacyProductAsync(FoodDiaryDbContext context, Product product) =>
        context.Database.ExecuteSqlAsync($"""
            INSERT INTO "Products" ("Id", "UserId", "Name", "BaseUnit", "BaseAmount", "DefaultPortionAmount",
                "CaloriesPerBase", "ProteinsPerBase", "FatsPerBase", "CarbsPerBase", "FiberPerBase", "AlcoholPerBase",
                "ProductType", "Visibility", "CreatedOnUtc")
            VALUES ({product.Id.Value}, {product.UserId.Value}, {product.Name}, {(int)product.BaseUnit}, {product.BaseAmount},
                {product.DefaultPortionAmount}, {product.CaloriesPerBase}, {product.ProteinsPerBase}, {product.FatsPerBase},
                {product.CarbsPerBase}, {product.FiberPerBase}, {product.AlcoholPerBase}, {(int)product.ProductType},
                {(int)product.Visibility}, {product.CreatedOnUtc});
            """);

    private async Task<FoodDiaryDbContext> CreateBaselineDatabaseAsync() {
        FoodDiaryDbContext context = databaseFixture.CreateDbContext(await databaseFixture.CreateIsolatedDatabaseAsync());
        try {
            await context.GetService<IMigrator>().MigrateAsync(Baseline);
            return context;
        } catch {
            await context.DisposeAsync();
            throw;
        }
    }

    private static Task AdoptAsync(FoodDiaryDbContext context) =>
        ExecuteFixtureAsync(context, "Adopt-InitialBaseline.sql");

    private static async Task ExecuteFixtureAsync(FoodDiaryDbContext context, string name) {
        await ExecuteSqlAsync(context, await ReadFixtureAsync(name));
    }

    private static async Task ExecuteSqlAsync(FoodDiaryDbContext context, string sql) {
        if (context.Database.GetDbConnection().State != ConnectionState.Open) {
            await context.Database.OpenConnectionAsync();
        }
        await using DbCommand command = context.Database.GetDbConnection().CreateCommand();
        // Execute the captured SQL verbatim; HTML/JSON braces are not format placeholders.
        command.CommandText = sql;
        await command.ExecuteNonQueryAsync();
    }

    private static Task<string> ReadFixtureAsync(string name) =>
        File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "Fixtures", name));

    private static async Task<string> ReadApplicationDataAsync(FoodDiaryDbContext context) {
        string[] tables = await context.Database.SqlQuery<string>($"""
            SELECT tablename::text AS "Value" FROM pg_tables
            WHERE schemaname = 'public' AND tablename <> '__EFMigrationsHistory' ORDER BY tablename
            """).ToArrayAsync();
        var rows = new List<string>();
        foreach (string table in tables) {
            string quotedTable = table.Replace("\"", "\"\"", StringComparison.Ordinal);
            string query = $"SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text COLLATE \"C\"), '[]'::jsonb)::text AS \"Value\" FROM public.\"{quotedTable}\" t";
            rows.Add(table + ":" + await context.Database.SqlQueryRaw<string>(query).SingleAsync());
        }
        return string.Join('\n', rows);
    }
}
