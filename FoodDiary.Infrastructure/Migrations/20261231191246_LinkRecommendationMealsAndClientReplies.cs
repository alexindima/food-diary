using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class LinkRecommendationMealsAndClientReplies : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<Guid>(
            name: "LastReadClientReplyId",
            table: "Recommendations",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "LinkedMealId",
            table: "Recommendations",
            type: "uuid",
            nullable: true);

        migrationBuilder.CreateIndex(
            name: "IX_Recommendations_LinkedMealId",
            table: "Recommendations",
            column: "LinkedMealId");

        migrationBuilder.AddForeignKey(
            name: "FK_Recommendations_Meals_LinkedMealId",
            table: "Recommendations",
            column: "LinkedMealId",
            principalTable: "Meals",
            principalColumn: "Id",
            onDelete: ReferentialAction.SetNull);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropForeignKey(
            name: "FK_Recommendations_Meals_LinkedMealId",
            table: "Recommendations");

        migrationBuilder.DropIndex(
            name: "IX_Recommendations_LinkedMealId",
            table: "Recommendations");

        migrationBuilder.DropColumn(
            name: "LastReadClientReplyId",
            table: "Recommendations");

        migrationBuilder.DropColumn(
            name: "LinkedMealId",
            table: "Recommendations");
    }
}
