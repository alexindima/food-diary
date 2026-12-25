using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class AddGoalMacroScaling : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<bool>(
            name: "ScaleMacrosWithCalories",
            table: "UserNutritionProfiles",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<bool>(
            name: "ScaleMacrosWithCalories",
            table: "UserGoalHistory",
            type: "boolean",
            nullable: false,
            defaultValue: false);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropColumn(
            name: "ScaleMacrosWithCalories",
            table: "UserNutritionProfiles");

        migrationBuilder.DropColumn(
            name: "ScaleMacrosWithCalories",
            table: "UserGoalHistory");
    }
}
