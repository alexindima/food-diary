using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class StoreFavoriteRecipeServingRevision : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<string>(
            name: "PreferredServingRevision",
            table: "FavoriteRecipes",
            type: "character varying(64)",
            maxLength: 64,
            nullable: true);

        migrationBuilder.AddColumn<double>(
            name: "PreferredServings",
            table: "FavoriteRecipes",
            type: "double precision",
            nullable: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropColumn(
            name: "PreferredServingRevision",
            table: "FavoriteRecipes");

        migrationBuilder.DropColumn(
            name: "PreferredServings",
            table: "FavoriteRecipes");
    }
}
