using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class DurableNotificationProgressAndBillingRetries : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<DateTime>(
            name: "NotificationsProcessedThroughUtc",
            table: "FastingOccurrences",
            type: "timestamp with time zone",
            nullable: true);

        // A first run after deployment must not rebuild notifications already purged from the feed.
        migrationBuilder.Sql("""
            UPDATE "FastingOccurrences"
            SET "NotificationsProcessedThroughUtc" = CURRENT_TIMESTAMP
            WHERE "Status" = 'Active';
            UPDATE "BillingWebhookEvents"
            SET "NextAttemptAtUtc" = NULL
            WHERE "Status" = 'failed' AND "AttemptCount" >= 10;
            """);

        migrationBuilder.AddColumn<int>(
            name: "ConfirmationEmailAttemptCount",
            table: "BillingCancellations",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<DateTime>(
            name: "ConfirmationEmailNextAttemptAtUtc",
            table: "BillingCancellations",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.AddColumn<int>(
            name: "ConfirmationTelegramAttemptCount",
            table: "BillingCancellations",
            type: "integer",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.AddColumn<DateTime>(
            name: "ConfirmationTelegramDispatchStartedAtUtc",
            table: "BillingCancellations",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.AddColumn<DateTime>(
            name: "ConfirmationTelegramNextAttemptAtUtc",
            table: "BillingCancellations",
            type: "timestamp with time zone",
            nullable: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropColumn(
            name: "NotificationsProcessedThroughUtc",
            table: "FastingOccurrences");

        migrationBuilder.DropColumn(
            name: "ConfirmationEmailAttemptCount",
            table: "BillingCancellations");

        migrationBuilder.DropColumn(
            name: "ConfirmationEmailNextAttemptAtUtc",
            table: "BillingCancellations");

        migrationBuilder.DropColumn(
            name: "ConfirmationTelegramAttemptCount",
            table: "BillingCancellations");

        migrationBuilder.DropColumn(
            name: "ConfirmationTelegramDispatchStartedAtUtc",
            table: "BillingCancellations");

        migrationBuilder.DropColumn(
            name: "ConfirmationTelegramNextAttemptAtUtc",
            table: "BillingCancellations");
    }
}
