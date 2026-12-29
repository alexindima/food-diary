using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class AddNutritionAssistant : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.CreateTable(
            name: "NutritionAssistantConversations",
            columns: table => new {
                UserId = table.Column<Guid>(type: "uuid", nullable: false),
                Revision = table.Column<long>(type: "bigint", nullable: false),
                Content = table.Column<string>(type: "jsonb", nullable: false),
                Allowance = table.Column<string>(type: "jsonb", nullable: false),
            },
            constraints: table => {
                table.PrimaryKey("PK_NutritionAssistantConversations", x => x.UserId);
                table.ForeignKey(
                    name: "FK_NutritionAssistantConversations_Users_UserId",
                    column: x => x.UserId,
                    principalTable: "Users",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateTable(
            name: "NutritionAssistantReceipts",
            columns: table => new {
                UserId = table.Column<Guid>(type: "uuid", nullable: false),
                OperationId = table.Column<Guid>(type: "uuid", nullable: false),
                ReservedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                PriceVersion = table.Column<string>(type: "character varying(96)", maxLength: 96, nullable: false),
                Microusd = table.Column<long>(type: "bigint", nullable: false),
                InputTokens = table.Column<int>(type: "integer", nullable: true),
                OutputTokens = table.Column<int>(type: "integer", nullable: true),
                PromptVersion = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: true),
                Published = table.Column<bool>(type: "boolean", nullable: false),
                Settled = table.Column<bool>(type: "boolean", nullable: false),
                Ambiguous = table.Column<bool>(type: "boolean", nullable: false),
            },
            constraints: table => {
                table.PrimaryKey("PK_NutritionAssistantReceipts", x => new { x.UserId, x.OperationId });
                table.ForeignKey(
                    name: "FK_NutritionAssistantReceipts_NutritionAssistantConversations_~",
                    column: x => x.UserId,
                    principalTable: "NutritionAssistantConversations",
                    principalColumn: "UserId",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_NutritionAssistantReceipts_UserId_ReservedAtUtc",
            table: "NutritionAssistantReceipts",
            columns: ["UserId", "ReservedAtUtc"]);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropTable(
            name: "NutritionAssistantReceipts");

        migrationBuilder.DropTable(
            name: "NutritionAssistantConversations");
    }
}
