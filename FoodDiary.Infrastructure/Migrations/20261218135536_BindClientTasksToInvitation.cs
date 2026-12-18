using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class BindClientTasksToInvitation : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<Guid>(
            name: "InvitationId",
            table: "ClientTasks",
            type: "uuid",
            nullable: true);

        // Bind history only when exactly one relationship covers the creation instant.
        // A later acceptance by the same pair never authorizes the earlier task.
        migrationBuilder.Sql("""
            WITH matches AS (
                SELECT task."Id", invitation."Id" AS invitation_id,
                       count(*) OVER (PARTITION BY task."Id") AS candidates
                FROM "ClientTasks" AS task
                JOIN "DietologistInvitations" AS invitation
                  ON invitation."ClientUserId" = task."ClientUserId"
                 AND invitation."DietologistUserId" = task."DietologistUserId"
                 AND invitation."AcceptedAtUtc" <= task."CreatedOnUtc"
                 AND ((invitation."Status" = 'Accepted' AND invitation."RevokedAtUtc" IS NULL)
                      OR invitation."RevokedAtUtc" > task."CreatedOnUtc")
            )
            UPDATE "ClientTasks" AS task
               SET "InvitationId" = matches.invitation_id
              FROM matches
             WHERE matches."Id" = task."Id" AND matches.candidates = 1
            """);

        migrationBuilder.CreateIndex(
            name: "IX_ClientTasks_InvitationId",
            table: "ClientTasks",
            column: "InvitationId");

        migrationBuilder.AddForeignKey(
            name: "FK_ClientTasks_DietologistInvitations_InvitationId",
            table: "ClientTasks",
            column: "InvitationId",
            principalTable: "DietologistInvitations",
            principalColumn: "Id",
            onDelete: ReferentialAction.Restrict);
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropForeignKey(
            name: "FK_ClientTasks_DietologistInvitations_InvitationId",
            table: "ClientTasks");

        migrationBuilder.DropIndex(
            name: "IX_ClientTasks_InvitationId",
            table: "ClientTasks");

        migrationBuilder.DropColumn(
            name: "InvitationId",
            table: "ClientTasks");
    }
}
