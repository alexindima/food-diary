using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class StoreWeeklyAnalysisRights : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.CreateTable(
            name: "UserWeeklyAnalysisWindows",
            columns: table => new {
                Id = table.Column<long>(type: "bigint", nullable: false)
                    .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                UserId = table.Column<Guid>(type: "uuid", nullable: false),
                ConsentId = table.Column<Guid>(type: "uuid", nullable: false),
                FromUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                UntilUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                TimeZoneId = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                TrialStartUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                HasPremiumRole = table.Column<bool>(type: "boolean", nullable: false),
                PremiumEndsAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                ManualEndsAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
            },
            constraints: table => {
                table.PrimaryKey("PK_UserWeeklyAnalysisWindows", x => x.Id);
                table.ForeignKey(
                    name: "FK_UserWeeklyAnalysisWindows_Users_UserId",
                    column: x => x.UserId,
                    principalTable: "Users",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "WeeklyNutritionAnalyses",
            columns: table => new {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                UserId = table.Column<Guid>(type: "uuid", nullable: false),
                ConsentId = table.Column<Guid>(type: "uuid", nullable: false),
                ConsentVersion = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                Language = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                Kind = table.Column<string>(type: "character varying(8)", maxLength: 8, nullable: false),
                Basis = table.Column<string>(type: "character varying(24)", maxLength: 24, nullable: false),
                Status = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                LocalStart = table.Column<DateOnly>(type: "date", nullable: false),
                TimeZoneId = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                StartUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                EndUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                TrialReportId = table.Column<Guid>(type: "uuid", nullable: true),
                ScheduledAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                NextAttemptAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                Attempt = table.Column<int>(type: "integer", nullable: false),
                LeaseUntilUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                FailureCode = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                DataVersion = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: true),
                PromptVersion = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                SchemaVersion = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: true),
                Model = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: true),
                UsageId = table.Column<Guid>(type: "uuid", nullable: true),
                VerifiedResultJson = table.Column<string>(type: "jsonb", nullable: true),
                FactsJson = table.Column<string>(type: "jsonb", nullable: true),
                CompletedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                ViewedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false),
                CreatedOnUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                ModifiedOnUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
            },
            constraints: table => {
                table.PrimaryKey("PK_WeeklyNutritionAnalyses", x => x.Id);
                table.UniqueConstraint("AK_WeeklyNutritionAnalyses_UserId_Id", x => new { x.UserId, x.Id });
                table.CheckConstraint("CK_WeeklyNutritionAnalyses_Kind", "(\"Kind\" = 'Trial' AND \"Basis\" = 'Trial') OR (\"Kind\" = 'Week' AND \"Basis\" IN ('ManualPremium', 'Premium'))");
                table.CheckConstraint("CK_WeeklyNutritionAnalyses_Period", "(\"StartUtc\" < \"EndUtc\" AND (\"Basis\" = 'Trial' OR EXTRACT(ISODOW FROM \"LocalStart\") = 1))");
                table.CheckConstraint("CK_WeeklyNutritionAnalyses_TrialLink", "(\"TrialReportId\" IS NOT NULL) = (\"Status\" = 'LinkedToTrial') AND (\"TrialReportId\" IS NULL OR \"Basis\" <> 'Trial')");
                table.ForeignKey(
                    name: "FK_WeeklyNutritionAnalyses_Users_UserId",
                    column: x => x.UserId,
                    principalTable: "Users",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_WeeklyNutritionAnalyses_WeeklyNutritionAnalyses_UserId_Tria~",
                    columns: x => new { x.UserId, x.TrialReportId },
                    principalTable: "WeeklyNutritionAnalyses",
                    principalColumns: ["UserId", "Id"]);
            });

        migrationBuilder.CreateIndex(
            name: "IX_UserWeeklyAnalysisWindows_UserId",
            table: "UserWeeklyAnalysisWindows",
            column: "UserId",
            unique: true,
            filter: "\"UntilUtc\" IS NULL");

        migrationBuilder.CreateIndex(
            name: "IX_UserWeeklyAnalysisWindows_UserId_ConsentId_FromUtc_Id",
            table: "UserWeeklyAnalysisWindows",
            columns: ["UserId", "ConsentId", "FromUtc", "Id"]);

        migrationBuilder.CreateIndex(
            name: "IX_WeeklyNutritionAnalyses_Status_ScheduledAtUtc_Id",
            table: "WeeklyNutritionAnalyses",
            columns: ["Status", "ScheduledAtUtc", "Id"]);

        migrationBuilder.CreateIndex(
            name: "IX_WeeklyNutritionAnalyses_UserId_LocalStart",
            table: "WeeklyNutritionAnalyses",
            columns: ["UserId", "LocalStart"],
            unique: true,
            filter: "\"Basis\" <> 'Trial'");

        migrationBuilder.CreateIndex(
            name: "IX_WeeklyNutritionAnalyses_UserId_StartUtc",
            table: "WeeklyNutritionAnalyses",
            columns: ["UserId", "StartUtc"],
            unique: true,
            filter: "\"Basis\" = 'Trial'");

        migrationBuilder.CreateIndex(
            name: "IX_WeeklyNutritionAnalyses_UserId_TrialReportId",
            table: "WeeklyNutritionAnalyses",
            columns: ["UserId", "TrialReportId"]);

        migrationBuilder.Sql("""
            CREATE FUNCTION fd_capture_analysis_access() RETURNS trigger
            LANGUAGE plpgsql AS $$
            DECLARE
                owner_id uuid;
                decision_id uuid;
                captured_at timestamptz;
            BEGIN
                IF TG_TABLE_NAME = 'UserRoles' THEN
                    owner_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."UserId" ELSE NEW."UserId" END;
                ELSE
                    owner_id := NEW."Id";
                END IF;

                -- Serialize profile/role changes with enrollment and reservation. A physical
                -- deletion cascades directly and must never re-create history for the owner.
                SELECT "WeeklyAnalysisConsentId" INTO decision_id FROM "Users"
                WHERE "Id" = owner_id FOR UPDATE;
                IF NOT FOUND THEN
                    RETURN NULL;
                END IF;

                IF decision_id IS NULL AND (TG_TABLE_NAME <> 'Users' OR TG_OP <> 'UPDATE') THEN
                    RETURN NULL;
                END IF;
                captured_at := clock_timestamp();
                UPDATE "UserWeeklyAnalysisWindows" SET "UntilUtc" = captured_at
                WHERE "UserId" = owner_id AND "UntilUtc" IS NULL;

                IF TG_TABLE_NAME = 'Users' AND TG_OP = 'UPDATE' THEN
                    IF OLD."WeeklyAnalysisConsentId" IS DISTINCT FROM decision_id OR NOT NEW."IsActive" OR NEW."DeletedAt" IS NOT NULL THEN
                        UPDATE "WeeklyNutritionAnalyses"
                        SET "Status" = 'Cancelled', "LeaseUntilUtc" = NULL, "NextAttemptAtUtc" = NULL, "ModifiedOnUtc" = captured_at
                        WHERE "UserId" = owner_id AND "Status" IN ('Pending', 'Processing', 'RetryScheduled');
                    END IF;
                END IF;

                IF decision_id IS NOT NULL THEN
                    INSERT INTO "UserWeeklyAnalysisWindows"
                        ("UserId", "ConsentId", "FromUtc", "TimeZoneId", "TrialStartUtc", "HasPremiumRole", "PremiumEndsAtUtc", "ManualEndsAtUtc")
                    SELECT u."Id", decision_id, captured_at, p."TimeZoneId", u."PremiumTrialStartedAtUtc",
                        EXISTS (SELECT 1 FROM "UserRoles" ur JOIN "Roles" r ON r."Id" = ur."RoleId"
                                WHERE ur."UserId" = owner_id AND r."Name" = 'Premium'),
                        u."PremiumAccessEndsAtUtc", u."ManualPremiumEndsAtUtc"
                    FROM "Users" u LEFT JOIN "UserPreferences" p ON p."Id" = u."Id"
                    WHERE u."Id" = owner_id AND u."IsActive" AND u."DeletedAt" IS NULL;
                END IF;
                RETURN NULL;
            END;
            $$;
            CREATE TRIGGER "TR_Users_AnalysisAccess" AFTER INSERT OR UPDATE OF
                "WeeklyAnalysisConsentId", "PremiumTrialStartedAtUtc", "ManualPremiumEndsAtUtc", "PremiumAccessEndsAtUtc", "IsActive", "DeletedAt"
                ON "Users" FOR EACH ROW EXECUTE FUNCTION fd_capture_analysis_access();
            CREATE TRIGGER "TR_Preferences_AnalysisAccess" AFTER INSERT OR UPDATE OF "TimeZoneId"
                ON "UserPreferences" FOR EACH ROW EXECUTE FUNCTION fd_capture_analysis_access();
            CREATE TRIGGER "TR_Roles_AnalysisAccess" AFTER INSERT OR DELETE
                ON "UserRoles" FOR EACH ROW EXECUTE FUNCTION fd_capture_analysis_access();

            -- Enroll active grants if the consent migration was deployed separately.
            UPDATE "Users" SET "WeeklyAnalysisConsentId" = "WeeklyAnalysisConsentId"
            WHERE "WeeklyAnalysisConsentId" IS NOT NULL;
            """);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.Sql("""
            DROP TRIGGER "TR_Users_AnalysisAccess" ON "Users";
            DROP TRIGGER "TR_Preferences_AnalysisAccess" ON "UserPreferences";
            DROP TRIGGER "TR_Roles_AnalysisAccess" ON "UserRoles";
            DROP FUNCTION fd_capture_analysis_access();
            """);

        migrationBuilder.DropTable(
            name: "UserWeeklyAnalysisWindows");

        migrationBuilder.DropTable(
            name: "WeeklyNutritionAnalyses");
    }
}
