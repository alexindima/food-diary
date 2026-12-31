using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class LinkClientTasksToDiaryMeals : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<Guid>(
            name: "LinkedMealId",
            table: "ClientTasks",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<DateOnly>(
            name: "MealDate",
            table: "ClientTasks",
            type: "date",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "MealType",
            table: "ClientTasks",
            type: "character varying(16)",
            maxLength: 16,
            nullable: true);

        migrationBuilder.AddColumn<bool>(
            name: "RequiresPhoto",
            table: "ClientTasks",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.CreateIndex(
            name: "IX_ClientTasks_ClientUserId_MealDate",
            table: "ClientTasks",
            columns: ["ClientUserId", "MealDate"],
            filter: "\"MealDate\" IS NOT NULL");

        migrationBuilder.CreateIndex(
            name: "IX_ClientTasks_LinkedMealId",
            table: "ClientTasks",
            column: "LinkedMealId");

        migrationBuilder.AddForeignKey(
            name: "FK_ClientTasks_Meals_LinkedMealId",
            table: "ClientTasks",
            column: "LinkedMealId",
            principalTable: "Meals",
            principalColumn: "Id",
            onDelete: ReferentialAction.SetNull);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropForeignKey(
            name: "FK_ClientTasks_Meals_LinkedMealId",
            table: "ClientTasks");

        migrationBuilder.DropIndex(
            name: "IX_ClientTasks_ClientUserId_MealDate",
            table: "ClientTasks");

        migrationBuilder.DropIndex(
            name: "IX_ClientTasks_LinkedMealId",
            table: "ClientTasks");

        migrationBuilder.DropColumn(
            name: "LinkedMealId",
            table: "ClientTasks");

        migrationBuilder.DropColumn(
            name: "MealDate",
            table: "ClientTasks");

        migrationBuilder.DropColumn(
            name: "MealType",
            table: "ClientTasks");

        migrationBuilder.DropColumn(
            name: "RequiresPhoto",
            table: "ClientTasks");
    }
}
