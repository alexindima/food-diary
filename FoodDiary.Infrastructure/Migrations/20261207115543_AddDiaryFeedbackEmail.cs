using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class AddDiaryFeedbackEmail : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) {
        migrationBuilder.CreateTable(
            name: "DiaryFeedbackReceipts",
            columns: table => new {
                UserId = table.Column<Guid>(type: "uuid", nullable: false),
                QueuedAtUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
            },
            constraints: table => {
                table.PrimaryKey("PK_DiaryFeedbackReceipts", x => x.UserId);
                table.ForeignKey(
                    name: "FK_DiaryFeedbackReceipts_Users_UserId",
                    column: x => x.UserId,
                    principalTable: "Users",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.Sql("""
            INSERT INTO "EmailTemplates" ("Id", "Key", "Locale", "Subject", "HtmlBody", "TextBody", "IsActive", "CreatedOnUtc")
            VALUES (
                'a69a36ee-21a8-400f-bf8e-86fef7c8e6be', 'diary_feedback', 'ru', 'Как вам было начать вести дневник в FoodDiary?',
                '<p>Здравствуйте! Я Дима, разработчик FoodDiary.</p><p>Как вам было вести дневник питания в FoodDiary в первые дни?</p><p>Если захотите поделиться, просто ответьте на это письмо. Пары слов достаточно. Спасибо!</p>',
                E'Здравствуйте! Я Дима, разработчик FoodDiary.\n\nКак вам было вести дневник питания в FoodDiary в первые дни?\n\nЕсли захотите поделиться, просто ответьте на это письмо. Пары слов достаточно. Спасибо!',
                TRUE, CURRENT_TIMESTAMP
            ), (
                '412ef9e6-fa93-4316-b8c9-34b30b2e7b41', 'diary_feedback', 'en', 'How was getting started with the FoodDiary food diary?',
                '<p>Hi! I’m Dima, the developer behind FoodDiary.</p><p>What was it like keeping a food diary in FoodDiary during your first few days?</p><p>If you’d like to share, just reply to this email. A few words are plenty. Thanks!</p>',
                E'Hi! I’m Dima, the developer behind FoodDiary.\n\nWhat was it like keeping a food diary in FoodDiary during your first few days?\n\nIf you’d like to share, just reply to this email. A few words are plenty. Thanks!',
                TRUE, CURRENT_TIMESTAMP
            ) ON CONFLICT ("Key", "Locale") DO NOTHING;
            """);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) {
        migrationBuilder.DropTable(
            name: "DiaryFeedbackReceipts");
    }
}
