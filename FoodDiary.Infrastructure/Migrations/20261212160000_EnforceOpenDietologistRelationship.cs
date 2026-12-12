using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class EnforceOpenDietologistRelationship : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        // Keep one valid accepted grant. Never guess which of several invitations the client intended.
        migrationBuilder.Sql("""
            LOCK TABLE "DietologistInvitations" IN SHARE ROW EXCLUSIVE MODE;

            UPDATE "DietologistInvitations"
            SET "Status" = 'Revoked',
                "RevokedAtUtc" = CURRENT_TIMESTAMP,
                "ModifiedOnUtc" = CURRENT_TIMESTAMP
            WHERE ("Status" = 'Accepted' AND ("DietologistUserId" IS NULL OR "AcceptedAtUtc" IS NULL))
               OR ("Status" = 'Pending' AND "ClientUserId" IN (
                       SELECT "ClientUserId"
                       FROM "DietologistInvitations"
                       WHERE "Status" IN ('Accepted', 'Pending')
                       GROUP BY "ClientUserId"
                       HAVING COUNT(*) > 1
                   ));
            """);

        migrationBuilder.AddCheckConstraint(
            name: "CK_DietologistInvitations_AcceptedIdentity",
            table: "DietologistInvitations",
            sql: "\"Status\" <> 'Accepted' OR (\"DietologistUserId\" IS NOT NULL AND \"AcceptedAtUtc\" IS NOT NULL)");

        migrationBuilder.CreateIndex(
            name: "IX_DietologistInvitations_OneOpenPerClient",
            table: "DietologistInvitations",
            column: "ClientUserId",
            unique: true,
            filter: "\"Status\" IN ('Accepted', 'Pending')");

        migrationBuilder.DropIndex(
            name: "IX_DietologistInvitations_OneAcceptedPerClient",
            table: "DietologistInvitations");
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        // Rolling back schema must not reactivate old invitations or access grants.
        migrationBuilder.CreateIndex(
            name: "IX_DietologistInvitations_OneAcceptedPerClient",
            table: "DietologistInvitations",
            column: "ClientUserId",
            unique: true,
            filter: "\"Status\" = 'Accepted'");

        migrationBuilder.DropIndex(
            name: "IX_DietologistInvitations_OneOpenPerClient",
            table: "DietologistInvitations");

        migrationBuilder.DropCheckConstraint(
            name: "CK_DietologistInvitations_AcceptedIdentity",
            table: "DietologistInvitations");
    }
}
