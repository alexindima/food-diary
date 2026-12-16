using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class TrackRenewalAttemptsAndAiUsageEstimates : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<string>(
            name: "RenewalAttemptKey",
            table: "BillingSubscriptions",
            type: "character varying(64)",
            maxLength: 64,
            nullable: true);

        migrationBuilder.AddColumn<DateTime>(
            name: "RenewalAttemptStartedAtUtc",
            table: "BillingSubscriptions",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.AddColumn<Guid>(
            name: "EstimatedUsageId",
            table: "AiQuotaReservations",
            type: "uuid",
            nullable: true);
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropColumn(
            name: "RenewalAttemptKey",
            table: "BillingSubscriptions");

        migrationBuilder.DropColumn(
            name: "RenewalAttemptStartedAtUtc",
            table: "BillingSubscriptions");

        migrationBuilder.DropColumn(
            name: "EstimatedUsageId",
            table: "AiQuotaReservations");
    }
}
