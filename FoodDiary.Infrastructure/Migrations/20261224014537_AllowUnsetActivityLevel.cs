using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class AllowUnsetActivityLevel : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AlterColumn<string>(
            name: "ActivityLevel",
            table: "UserNutritionProfiles",
            type: "text",
            nullable: true,
            oldClrType: typeof(string),
            oldType: "text");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.Sql("""
            UPDATE "UserNutritionProfiles" SET "ActivityLevel" = 'Moderate' WHERE "ActivityLevel" IS NULL;
            """);

        migrationBuilder.AlterColumn<string>(
            name: "ActivityLevel",
            table: "UserNutritionProfiles",
            type: "text",
            nullable: false,
            oldClrType: typeof(string),
            oldType: "text",
            oldNullable: true);
    }
}
