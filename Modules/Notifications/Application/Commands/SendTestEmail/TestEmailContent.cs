using System.Net;
using FoodDiary.Email.Contracts.Email.Common;

namespace FoodDiary.Modules.Notifications.Application.Commands.SendTestEmail;

internal static class TestEmailContent {
    public static EmailMessage Create(EmailOptions options, string email, string locale) {
        bool isRussian = string.Equals(locale, "ru", StringComparison.Ordinal);
        string subject = isRussian
            ? "Тестовое письмо FoodDiary"
            : "FoodDiary test email";
        string intro = isRussian
            ? "Это тестовое письмо отправлено из вашего локального FoodDiary через MailRelay."
            : "This test email was sent from your local FoodDiary through MailRelay.";
        string footer = isRussian
            ? "Если письмо дошло, основной путь отправки работает."
            : "If this message arrived, the main email dispatch path is working.";

        string brand = WebUtility.HtmlEncode(string.IsNullOrWhiteSpace(options.FromName) ? "FoodDiary" : options.FromName);
        string ctaLink = WebUtility.HtmlEncode(options.FrontendBaseUrl);
        string copyLinkHint = isRussian
            ? "Если кнопка не работает, скопируйте ссылку в браузер:"
            : "If the button doesn't work, copy and paste this link into your browser:";
        string html = $"""
                <!doctype html>
                <html lang="{locale}">
                  <head>
                    <meta charset="UTF-8">
                    <meta name="viewport" content="width=device-width, initial-scale=1.0">
                    <title>{subject}</title>
                  </head>
                  <body style="margin:0;padding:0;background-color:#f4f6fb;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f6fb;padding:32px 16px;">
                      <tr>
                        <td align="center">
                          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:16px;box-shadow:0 12px 30px rgba(15,23,42,0.12);overflow:hidden;">
                            <tr>
                              <td style="padding:24px 28px;background:#101827;color:#ffffff;font-family:Segoe UI,Arial,sans-serif;font-size:18px;font-weight:600;">
                                {brand}
                              </td>
                            </tr>
                            <tr>
                              <td style="padding:28px;font-family:Segoe UI,Arial,sans-serif;color:#0f172a;">
                                <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;">{subject}</h1>
                                <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#475569;">{intro}</p>
                                <table role="presentation" cellspacing="0" cellpadding="0">
                                  <tr>
                                    <td style="border-radius:10px;background:#2563eb;">
                                      <a href="{ctaLink}" style="display:inline-block;padding:12px 20px;font-size:15px;color:#ffffff;text-decoration:none;font-weight:600;">
                                        FoodDiary
                                      </a>
                                    </td>
                                  </tr>
                                </table>
                                <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#64748b;">{footer}</p>
                              </td>
                            </tr>
                            <tr>
                              <td style="padding:16px 28px;background:#f8fafc;color:#64748b;font-family:Segoe UI,Arial,sans-serif;font-size:12px;">
                                {copyLinkHint}<br>
                                <span style="word-break:break-all;color:#64748b;">{ctaLink}</span>
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </body>
                </html>
                """;

        return new EmailMessage(options.FromAddress, options.FromName, [email], subject, html,
            intro + Environment.NewLine + footer, Purpose: "template_test");
    }
}
