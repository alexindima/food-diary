using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class FenceRecognitionClaims : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        // Queued and historical jobs have no claim. Old running jobs still expire through maintenance.
        migrationBuilder.AddColumn<Guid>(
            name: "ClaimId",
            table: "FoodRecognitionJobs",
            type: "uuid",
            nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropColumn(
            name: "ClaimId",
            table: "FoodRecognitionJobs");
    }
}
