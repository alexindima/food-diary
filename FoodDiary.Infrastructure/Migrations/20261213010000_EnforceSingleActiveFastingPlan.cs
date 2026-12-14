using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class EnforceSingleActiveFastingPlan : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        // Prefer a usable active interval, then the most recent plan. Keep completed history intact.
        migrationBuilder.Sql("""
            LOCK TABLE "FastingPlans", "FastingOccurrences" IN SHARE ROW EXCLUSIVE MODE;
            WITH ranked AS (
                SELECT p."Id", row_number() OVER (
                    PARTITION BY p."UserId"
                    ORDER BY EXISTS (
                        SELECT 1 FROM "FastingOccurrences" o
                        WHERE o."PlanId" = p."Id" AND o."Status" = 'Active'
                    ) DESC, p."StartedAtUtc" DESC, p."Id" DESC
                ) AS position
                FROM "FastingPlans" p
                WHERE p."Status" = 'Active'
            ), stopped AS (
                UPDATE "FastingPlans" p
                SET "Status" = 'Stopped',
                    "StoppedAtUtc" = GREATEST(p."StartedAtUtc", CURRENT_TIMESTAMP),
                    "ModifiedOnUtc" = CURRENT_TIMESTAMP
                FROM ranked r
                WHERE p."Id" = r."Id" AND r.position > 1
                RETURNING p."Id"
            )
            UPDATE "FastingOccurrences" o
            SET "Status" = CASE WHEN o."Status" = 'Active' THEN 'Interrupted' ELSE 'Skipped' END,
                "EndedAtUtc" = GREATEST(o."StartedAtUtc", CURRENT_TIMESTAMP),
                "ModifiedOnUtc" = CURRENT_TIMESTAMP
            FROM stopped s
            WHERE o."PlanId" = s."Id" AND o."Status" IN ('Active', 'Scheduled', 'Postponed');
            """);

        migrationBuilder.CreateIndex(
            name: "IX_FastingPlans_OneActivePerUser",
            table: "FastingPlans",
            column: "UserId",
            unique: true,
            filter: "\"Status\" = 'Active'");
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        // Dropping the constraint must never restart a stopped plan.
        migrationBuilder.DropIndex(
            name: "IX_FastingPlans_OneActivePerUser",
            table: "FastingPlans");
    }
}
