using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class AddFeatureRollouts : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.CreateTable(
            name: "FeatureRollouts",
            columns: table => new {
                Key = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                Mode = table.Column<string>(type: "character varying(16)", maxLength: 16, nullable: false),
            },
            constraints: table => {
                table.PrimaryKey("PK_FeatureRollouts", x => x.Key);
                table.CheckConstraint("CK_FeatureRollouts_Mode", "\"Mode\" IN ('Off', 'Testers', 'Everyone')");
            });

        migrationBuilder.CreateTable(
            name: "FeatureTesters",
            columns: table => new {
                UserId = table.Column<Guid>(type: "uuid", nullable: false),
            },
            constraints: table => {
                table.PrimaryKey("PK_FeatureTesters", x => x.UserId);
                table.ForeignKey(
                    name: "FK_FeatureTesters_Users_UserId",
                    column: x => x.UserId,
                    principalTable: "Users",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropTable(
            name: "FeatureRollouts");

        migrationBuilder.DropTable(
            name: "FeatureTesters");
    }
}
