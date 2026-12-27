using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class AddWeeklyAnalysisConsent : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<DateTime>(
            name: "WeeklyAnalysisAcceptedAtUtc",
            table: "Users",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "WeeklyAnalysisConsentId",
            table: "Users",
            type: "uuid",
            nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "WeeklyAnalysisNoticeVersion",
            table: "Users",
            type: "character varying(64)",
            maxLength: 64,
            nullable: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropColumn(
            name: "WeeklyAnalysisAcceptedAtUtc",
            table: "Users");

        migrationBuilder.DropColumn(
            name: "WeeklyAnalysisConsentId",
            table: "Users");

        migrationBuilder.DropColumn(
            name: "WeeklyAnalysisNoticeVersion",
            table: "Users");
    }
}
