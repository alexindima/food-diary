using System.Globalization;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;

namespace FoodDiary.Modules.Identity.Application.Authentication.Services;

internal static class EmailLoginCodeTemplate {
    public static EmailTemplateContent Render(string code, int lifetimeMinutes, string locale) {
        if (string.IsNullOrEmpty(code) || !code.All(char.IsAsciiDigit)) {
            throw new ArgumentException("The sign-in code must contain only digits.", nameof(code));
        }

        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(lifetimeMinutes);
        bool russian = string.Equals(locale, "ru", StringComparison.Ordinal);
        string minutes = lifetimeMinutes.ToString(CultureInfo.InvariantCulture);
        string subject = russian ? "Код для входа в Food Diary" : "Your Food Diary sign-in code";
        string title = russian ? "Код для входа" : "Your sign-in code";
        string instruction = russian
            ? $"Введите этот одноразовый код в Food Diary. Он действует {minutes} мин. с момента запроса."
            : $"Enter this one-time code in Food Diary. It expires {minutes} {(lifetimeMinutes == 1 ? "minute" : "minutes")} after your request.";
        string warning = russian
            ? "Никому не сообщайте код. Если вы не запрашивали вход, просто проигнорируйте это письмо."
            : "Never share this code. If you didn't request it, you can ignore this email.";
        string text = $"{instruction}\n\n{code}\n\n{warning}";
        string html = $"""
            <!doctype html>
            <html lang="{locale}">
              <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>{subject}</title>
              </head>
              <body style="margin:0;padding:0;background:#f4f6fb;font-family:Segoe UI,Arial,sans-serif;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td align="center" style="padding:32px 16px;">
                      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;">
                        <tr>
                          <td style="padding:20px 24px;background:#101827;color:#ffffff;font-size:18px;font-weight:600;">Food Diary</td>
                        </tr>
                        <tr>
                          <td style="padding:24px;color:#475569;font-size:15px;line-height:1.6;">
                            <h1 style="margin:0 0 12px;color:#0f172a;font-size:22px;">{title}</h1>
                            <p style="margin:0;">{instruction}</p>
                            <p dir="ltr" style="margin:20px 0;padding:14px 0;border-radius:12px;background:#eff6ff;text-align:center;color:#1e40af;font:700 32px monospace;letter-spacing:5px;">{code}</p>
                            <p style="margin:0;font-size:14px;">{warning}</p>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </body>
            </html>
            """;
        return new EmailTemplateContent(subject, html, text);
    }
}
