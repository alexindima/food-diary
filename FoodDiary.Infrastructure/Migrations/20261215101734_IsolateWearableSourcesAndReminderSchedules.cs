using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class IsolateWearableSourcesAndReminderSchedules : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropIndex(
            name: "IX_WearableSyncEntries_UserId_Provider_DataType_Date",
            table: "WearableSyncEntries");

        // Preserve the previous conservative schedule boundary for legacy goals.
        migrationBuilder.Sql("""
            ALTER TABLE "WeeklyGoals" ADD COLUMN "ReminderScheduleChangedAtUtc" timestamp with time zone;
            UPDATE "WeeklyGoals" SET "ReminderScheduleChangedAtUtc" = COALESCE("ModifiedOnUtc", "CreatedOnUtc");
            ALTER TABLE "WeeklyGoals" ALTER COLUMN "ReminderScheduleChangedAtUtc" SET NOT NULL;
            """);

        migrationBuilder.AddColumn<int>(
            name: "SourceRevision",
            table: "WearableSyncEntries",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<int>(
            name: "SourceRevision",
            table: "WearableConnections",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        // CycleProfiles uses PostgreSQL system column xmin. No user column is needed.
        migrationBuilder.CreateIndex(
            name: "IX_WearableSyncEntries_UserId_Provider_SourceRevision_DataType~",
            table: "WearableSyncEntries",
            columns: ["UserId", "Provider", "SourceRevision", "DataType", "Date"],
            unique: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        // The old schema cannot represent more than one source without mixing readings.
        migrationBuilder.Sql("""
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM "WearableSyncEntries" WHERE "SourceRevision" <> 0)
                    OR EXISTS (SELECT 1 FROM "WearableConnections" WHERE "SourceRevision" <> 0) THEN
                    RAISE EXCEPTION 'Cannot remove source history after wearable account changes.';
                END IF;
            END $$;
            """);

        migrationBuilder.DropIndex(
            name: "IX_WearableSyncEntries_UserId_Provider_SourceRevision_DataType~",
            table: "WearableSyncEntries");

        migrationBuilder.DropColumn(
            name: "ReminderScheduleChangedAtUtc",
            table: "WeeklyGoals");

        migrationBuilder.DropColumn(
            name: "SourceRevision",
            table: "WearableSyncEntries");

        migrationBuilder.DropColumn(
            name: "SourceRevision",
            table: "WearableConnections");

        migrationBuilder.CreateIndex(
            name: "IX_WearableSyncEntries_UserId_Provider_DataType_Date",
            table: "WearableSyncEntries",
            columns: ["UserId", "Provider", "DataType", "Date"],
            unique: true);
    }
}
