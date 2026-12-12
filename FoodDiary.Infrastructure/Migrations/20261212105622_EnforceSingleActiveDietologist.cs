using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class EnforceSingleActiveDietologist : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        // Keep the set of conflicting clients stable until the unique index takes over.
        // Revoke every ambiguous grant without guessing which dietologist the client intended.
        migrationBuilder.Sql("""
            LOCK TABLE "DietologistInvitations" IN SHARE ROW EXCLUSIVE MODE;

            UPDATE "DietologistInvitations"
            SET "Status" = 'Revoked',
                "RevokedAtUtc" = CURRENT_TIMESTAMP,
                "ModifiedOnUtc" = CURRENT_TIMESTAMP
            WHERE "Status" = 'Accepted'
              AND "ClientUserId" IN (
                  SELECT "ClientUserId"
                  FROM "DietologistInvitations"
                  WHERE "Status" = 'Accepted'
                  GROUP BY "ClientUserId"
                  HAVING COUNT(*) > 1
              );
            """);

        migrationBuilder.CreateIndex(
            name: "IX_DietologistInvitations_OneAcceptedPerClient",
            table: "DietologistInvitations",
            column: "ClientUserId",
            unique: true,
            filter: "\"Status\" = 'Accepted'");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        // Rolling back the schema must never restore access without fresh consent.
        migrationBuilder.DropIndex(
            name: "IX_DietologistInvitations_OneAcceptedPerClient",
            table: "DietologistInvitations");
    }
}
