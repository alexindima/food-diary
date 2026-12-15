using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

[ExcludeFromCodeCoverage]
public partial class IndexBillingAgreementHistory : Migration {
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.CreateIndex(
            name: "IX_BillingWebhookEvents_ProcessedAgreement",
            table: "BillingWebhookEvents",
            columns: ["Provider", "ExternalObjectId", "ProcessedAtUtc"],
            filter: "\"Status\" = 'processed'");
    }

    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropIndex(
            name: "IX_BillingWebhookEvents_ProcessedAgreement",
            table: "BillingWebhookEvents");
    }
}
