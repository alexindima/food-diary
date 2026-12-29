using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class SchedulePersonalMealPlans : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<DateOnly>(
            name: "SourcePlanDate",
            table: "Meals",
            type: "date",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "SourcePlanMealId",
            table: "Meals",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "SourcePlanId",
            table: "MealPlans",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<DateOnly>(
            name: "StartDate",
            table: "MealPlans",
            type: "date",
            nullable: true);

        migrationBuilder.CreateIndex(
            name: "IX_Meals_UserId_SourcePlanDate_SourcePlanMealId",
            table: "Meals",
            columns: ["UserId", "SourcePlanDate", "SourcePlanMealId"],
            unique: true,
            filter: "\"SourcePlanMealId\" IS NOT NULL");

        migrationBuilder.CreateIndex(
            name: "IX_MealPlans_ActiveOwner",
            table: "MealPlans",
            column: "UserId",
            unique: true,
            filter: "\"StartDate\" IS NOT NULL");

        migrationBuilder.CreateIndex(
            name: "IX_MealPlans_UserId_SourcePlanId",
            table: "MealPlans",
            columns: ["UserId", "SourcePlanId"],
            unique: true,
            filter: "\"SourcePlanId\" IS NOT NULL");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropIndex(
            name: "IX_Meals_UserId_SourcePlanDate_SourcePlanMealId",
            table: "Meals");

        migrationBuilder.DropIndex(
            name: "IX_MealPlans_ActiveOwner",
            table: "MealPlans");

        migrationBuilder.DropIndex(
            name: "IX_MealPlans_UserId_SourcePlanId",
            table: "MealPlans");

        migrationBuilder.DropColumn(
            name: "SourcePlanDate",
            table: "Meals");

        migrationBuilder.DropColumn(
            name: "SourcePlanMealId",
            table: "Meals");

        migrationBuilder.DropColumn(
            name: "SourcePlanId",
            table: "MealPlans");

        migrationBuilder.DropColumn(
            name: "StartDate",
            table: "MealPlans");
    }
}
