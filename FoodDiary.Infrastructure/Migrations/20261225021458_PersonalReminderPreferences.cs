using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class PersonalReminderPreferences : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.AddColumn<DateTime>(
            name: "MealReminderChangedOnUtc",
            table: "UserPreferences",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.AddColumn<bool>(
            name: "MealReminderEnabled",
            table: "UserPreferences",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<int>(
            name: "MealReminderMinuteOfDay",
            table: "UserPreferences",
            type: "integer",
            nullable: false,
            defaultValue: 1200);

        migrationBuilder.AddColumn<DateTime>(
            name: "WeightReminderChangedOnUtc",
            table: "UserPreferences",
            type: "timestamp with time zone",
            nullable: true);

        migrationBuilder.AddColumn<bool>(
            name: "WeightReminderEnabled",
            table: "UserPreferences",
            type: "boolean",
            nullable: false,
            defaultValue: false);

        migrationBuilder.AddColumn<int>(
            name: "WeightReminderIsoDayOfWeek",
            table: "UserPreferences",
            type: "integer",
            nullable: false,
            defaultValue: 7);

        migrationBuilder.AddColumn<int>(
            name: "WeightReminderMinuteOfDay",
            table: "UserPreferences",
            type: "integer",
            nullable: false,
            defaultValue: 540);

        migrationBuilder.CreateIndex(
            name: "IX_UserPreferences_PersonalReminders",
            table: "UserPreferences",
            column: "Id",
            filter: "\"MealReminderEnabled\" OR \"WeightReminderEnabled\"");

        migrationBuilder.CreateIndex(
            name: "IX_Notifications_UserId_Type_ReferenceId",
            table: "Notifications",
            columns: ["UserId", "Type", "ReferenceId"],
            unique: true,
            filter: "\"Type\" IN ('MealReminder', 'WeightReminder')");
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropIndex(
            name: "IX_UserPreferences_PersonalReminders",
            table: "UserPreferences");

        migrationBuilder.DropIndex(
            name: "IX_Notifications_UserId_Type_ReferenceId",
            table: "Notifications");

        migrationBuilder.DropColumn(
            name: "MealReminderChangedOnUtc",
            table: "UserPreferences");

        migrationBuilder.DropColumn(
            name: "MealReminderEnabled",
            table: "UserPreferences");

        migrationBuilder.DropColumn(
            name: "MealReminderMinuteOfDay",
            table: "UserPreferences");

        migrationBuilder.DropColumn(
            name: "WeightReminderChangedOnUtc",
            table: "UserPreferences");

        migrationBuilder.DropColumn(
            name: "WeightReminderEnabled",
            table: "UserPreferences");

        migrationBuilder.DropColumn(
            name: "WeightReminderIsoDayOfWeek",
            table: "UserPreferences");

        migrationBuilder.DropColumn(
            name: "WeightReminderMinuteOfDay",
            table: "UserPreferences");
    }
}
