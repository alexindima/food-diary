using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class LinkDietitianAdviceAndTasks : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<Guid>(
            name: "InvitationId",
            table: "Recommendations",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "LastReadReplyId",
            table: "Recommendations",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "RecommendationId",
            table: "ClientTasks",
            type: "uuid",
            nullable: true);

        // Only bind legacy advice when exactly one accepted interval covered its creation.
        migrationBuilder.Sql("""
            WITH matches AS (
                SELECT r."Id", (array_agg(i."Id"))[1] AS invitation_id
                FROM "Recommendations" r
                JOIN "DietologistInvitations" i
                  ON i."ClientUserId" = r."ClientUserId"
                 AND i."DietologistUserId" = r."DietologistUserId"
                 AND i."AcceptedAtUtc" <= r."CreatedOnUtc"
                 AND (i."RevokedAtUtc" IS NULL OR r."CreatedOnUtc" < i."RevokedAtUtc")
                GROUP BY r."Id" HAVING count(*) = 1
            )
            UPDATE "Recommendations" r SET "InvitationId" = matches.invitation_id
            FROM matches WHERE matches."Id" = r."Id";

            UPDATE "Recommendations" r SET "LastReadReplyId" = (
                SELECT c."Id" FROM "RecommendationComments" c
                WHERE c."RecommendationId" = r."Id"
                  AND c."AuthorUserId" = r."DietologistUserId"
                  AND c."CreatedOnUtc" <= r."ReadAtUtc"
                ORDER BY c."CreatedOnUtc" DESC, c."Id" DESC LIMIT 1
            ) WHERE r."ReadAtUtc" IS NOT NULL;
            """);

        migrationBuilder.CreateIndex(
            name: "IX_Recommendations_InvitationId",
            table: "Recommendations",
            column: "InvitationId");

        migrationBuilder.CreateIndex(
            name: "IX_ClientTasks_ClientUserId_DueAtUtc",
            table: "ClientTasks",
            columns: ["ClientUserId", "DueAtUtc"]);

        migrationBuilder.CreateIndex(
            name: "IX_ClientTasks_RecommendationId",
            table: "ClientTasks",
            column: "RecommendationId");

        migrationBuilder.AddForeignKey(
            name: "FK_ClientTasks_Recommendations_RecommendationId",
            table: "ClientTasks",
            column: "RecommendationId",
            principalTable: "Recommendations",
            principalColumn: "Id",
            onDelete: ReferentialAction.SetNull);

        migrationBuilder.AddForeignKey(
            name: "FK_Recommendations_DietologistInvitations_InvitationId",
            table: "Recommendations",
            column: "InvitationId",
            principalTable: "DietologistInvitations",
            principalColumn: "Id",
            onDelete: ReferentialAction.SetNull);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropForeignKey(
            name: "FK_ClientTasks_Recommendations_RecommendationId",
            table: "ClientTasks");

        migrationBuilder.DropForeignKey(
            name: "FK_Recommendations_DietologistInvitations_InvitationId",
            table: "Recommendations");

        migrationBuilder.DropIndex(
            name: "IX_Recommendations_InvitationId",
            table: "Recommendations");

        migrationBuilder.DropIndex(
            name: "IX_ClientTasks_ClientUserId_DueAtUtc",
            table: "ClientTasks");

        migrationBuilder.DropIndex(
            name: "IX_ClientTasks_RecommendationId",
            table: "ClientTasks");

        migrationBuilder.DropColumn(
            name: "InvitationId",
            table: "Recommendations");

        migrationBuilder.DropColumn(
            name: "LastReadReplyId",
            table: "Recommendations");

        migrationBuilder.DropColumn(
            name: "RecommendationId",
            table: "ClientTasks");
    }
}
