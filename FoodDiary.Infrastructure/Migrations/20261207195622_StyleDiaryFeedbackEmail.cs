using System.Diagnostics.CodeAnalysis;
using Microsoft.EntityFrameworkCore.Migrations;

namespace FoodDiary.Infrastructure.Migrations;

/// <inheritdoc />
[ExcludeFromCodeCoverage]
public partial class StyleDiaryFeedbackEmail : Migration {
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder) => UpdateDefaultHtml(migrationBuilder, restore: false);

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder) => UpdateDefaultHtml(migrationBuilder, restore: true);

    private static void UpdateDefaultHtml(MigrationBuilder migrationBuilder, bool restore) {
        string oldHtml = restore ? "styled_html" : "original_html";
        string newHtml = restore ? "original_html" : "styled_html";

        // Match the default body exactly so template edits survive in either migration direction.
        migrationBuilder.Sql($$"""
            WITH localized(locale, heading, greeting, question, reply) AS (
                VALUES
                    ('ru', 'Как вам было начать вести дневник в FoodDiary?',
                     'Здравствуйте! Я Дима, разработчик FoodDiary.',
                     'Как вам было вести дневник питания в FoodDiary в первые дни?',
                     'Если захотите поделиться, просто ответьте на это письмо. Пары слов достаточно. Спасибо!'),
                    ('en', 'How was getting started with the FoodDiary food diary?',
                     'Hi! I’m Dima, the developer behind FoodDiary.',
                     'What was it like keeping a food diary in FoodDiary during your first few days?',
                     'If you’d like to share, just reply to this email. A few words are plenty. Thanks!')
            ), bodies AS (
                SELECT locale,
                    '<p>' || greeting || '</p><p>' || question || '</p><p>' || reply || '</p>' AS original_html,
                    format($email$<!doctype html>
            <html lang="%1$s">
              <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>%2$s</title>
              </head>
              <body style="margin:0;padding:0;background-color:#f4f6fb;">
                <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" bgcolor="#f4f6fb" style="background-color:#f4f6fb;">
                  <tr>
                    <td align="center" style="padding:32px 16px;">
                      <table role="presentation" width="100%%" cellspacing="0" cellpadding="0" bgcolor="#ffffff"
                             style="max-width:600px;background-color:#ffffff;border-radius:16px;box-shadow:0 12px 30px rgba(15,23,42,0.12);">
                        <tr>
                          <td bgcolor="#101827" style="padding:24px 28px;background-color:#101827;border-radius:16px 16px 0 0;
                              color:#ffffff;font-family:Segoe UI,Arial,sans-serif;font-size:18px;font-weight:600;">
                            FoodDiary
                          </td>
                        </tr>
                        <tr>
                          <td style="padding:28px;font-family:Segoe UI,Arial,sans-serif;color:#0f172a;">
                            <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;">%2$s</h1>
                            <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#475569;">%3$s</p>
                            <p style="margin:0;font-size:15px;line-height:1.6;color:#475569;">%4$s</p>
                          </td>
                        </tr>
                        <tr>
                          <td bgcolor="#f8fafc" style="padding:16px 28px;background-color:#f8fafc;border-radius:0 0 16px 16px;
                              color:#475569;font-family:Segoe UI,Arial,sans-serif;font-size:14px;line-height:1.6;">
                            %5$s
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </body>
            </html>$email$, locale, heading, greeting, question, reply) AS styled_html
                FROM localized
            )
            UPDATE "EmailTemplates" AS template
            SET "HtmlBody" = bodies.{{newHtml}}
            FROM bodies
            WHERE template."Key" = 'diary_feedback'
              AND template."Locale" = bodies.locale
              AND template."HtmlBody" = bodies.{{oldHtml}};
            """);
    }
}
