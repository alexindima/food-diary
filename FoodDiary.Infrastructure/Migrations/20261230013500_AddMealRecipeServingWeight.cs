using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class AddMealRecipeServingWeight : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        // The recipe may have changed since a meal was logged. Never reconstruct old weights from today's recipe.
        migrationBuilder.AddColumn<double>(
            name: "SnapshotRecipeGramsPerServing",
            table: "MealItems",
            type: "double precision",
            nullable: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropColumn(
            name: "SnapshotRecipeGramsPerServing",
            table: "MealItems");
    }
}
