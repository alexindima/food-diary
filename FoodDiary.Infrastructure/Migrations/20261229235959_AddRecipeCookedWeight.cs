using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class AddRecipeCookedWeight : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<double>(
            name: "CookedWeightGrams",
            table: "Recipes",
            type: "double precision",
            nullable: true);

        migrationBuilder.AddCheckConstraint(
            name: "CK_Recipes_CookedWeightGrams",
            table: "Recipes",
            sql: "\"CookedWeightGrams\" BETWEEN 0.1 AND 1000000");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropCheckConstraint(
            name: "CK_Recipes_CookedWeightGrams",
            table: "Recipes");

        migrationBuilder.DropColumn(
            name: "CookedWeightGrams",
            table: "Recipes");
    }
}
