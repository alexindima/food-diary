using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class AddLessonCategoryDefinitions : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AlterColumn<string>(
            name: "Category",
            table: "NutritionLessons",
            type: "character varying(64)",
            maxLength: 64,
            nullable: false,
            oldClrType: typeof(string),
            oldType: "character varying(32)",
            oldMaxLength: 32);

        migrationBuilder.CreateTable(
            name: "LessonCategoryDefinitions",
            columns: table => new {
                Category = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                Locale = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                Label = table.Column<string>(type: "character varying(128)", maxLength: 128, nullable: true),
                Icon = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true),
                Color = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: true),
            },
            constraints: table => table.PrimaryKey("PK_LessonCategoryDefinitions", x => new { x.Locale, x.Category }));
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropTable(
            name: "LessonCategoryDefinitions");

        migrationBuilder.AlterColumn<string>(
            name: "Category",
            table: "NutritionLessons",
            type: "character varying(32)",
            maxLength: 32,
            nullable: false,
            oldClrType: typeof(string),
            oldType: "character varying(64)",
            oldMaxLength: 64);
    }
}
