using FoodDiary.Mediator;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.EmailTemplates.Contracts.Queries.ResolveEmailTemplate;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Email.Contracts.Email.Common;
using System.Net;
using System.Text.RegularExpressions;

namespace FoodDiary.Modules.Dietologist.Application.Services;

public sealed class DietologistEmailSender(
    EmailOptions options,
    ISender sender,
    IEmailOutbox emailOutbox) : IDietologistEmailSender {
    private const string TemplateKey = IInvitationEmailEligibility.Purpose;

    public async Task SendDietologistInvitationAsync(
        DietologistInvitationMessage message,
        CancellationToken cancellationToken = default) {
        string link = BuildInvitationLink(message.InvitationId);
        string locale = NormalizeLanguage(message.Language);
        string clientName = BuildClientName(message.ClientFirstName, message.ClientLastName);
        string brand = string.IsNullOrWhiteSpace(options.FromName) ? "FoodDiary" : options.FromName;
        EmailTemplateContent? template = await sender.Send(new ResolveEmailTemplateQuery(TemplateKey, locale), cancellationToken);
        (string fallbackSubject, string fallbackHtml, string fallbackText) = CreateFallbackContent(locale, clientName, link, brand);

        string subject = template is null
            ? fallbackSubject
            : ApplyTemplateTokens(template.Subject, link, brand, clientName);
        string htmlBody = template is null || string.IsNullOrWhiteSpace(template.HtmlBody)
            ? fallbackHtml
            : ApplyTemplateTokens(template.HtmlBody, WebUtility.HtmlEncode(link), WebUtility.HtmlEncode(brand), WebUtility.HtmlEncode(clientName));
        string textBody = template is null || string.IsNullOrWhiteSpace(template.TextBody)
            ? fallbackText
            : ApplyTemplateTokens(template.TextBody, link, brand, clientName);

        await DispatchAsync(message.ToEmail, message.InvitationId, subject, htmlBody, textBody, cancellationToken);
    }

    private string BuildInvitationLink(Guid invitationId) {
        if (string.IsNullOrWhiteSpace(options.FrontendBaseUrl)) {
            throw new InvalidOperationException("Email FrontendBaseUrl is not configured.");
        }

        string baseUrl = options.FrontendBaseUrl.TrimEnd('/');
        return $"{baseUrl}/dietologist-invitations/{Uri.EscapeDataString(invitationId.ToString())}";
    }

    private static string BuildClientName(string? firstName, string? lastName) {
        string name = $"{firstName} {lastName}".Trim();
        return string.IsNullOrWhiteSpace(name) ? "A user" : name;
    }

    private static string NormalizeLanguage(string? value) {
        if (string.IsNullOrWhiteSpace(value)) {
            return "en";
        }

        string lower = value.Trim().ToLowerInvariant();
        return lower.StartsWith("ru", StringComparison.Ordinal) ? "ru" : "en";
    }

    private static (string Subject, string Html, string Text) CreateFallbackContent(
        string locale,
        string clientName,
        string link,
        string brand) {
        bool isRu = string.Equals(locale, "ru", StringComparison.Ordinal);
        string subject = isRu
            ? "\u041f\u0440\u0438\u0433\u043b\u0430\u0448\u0435\u043d\u0438\u0435 \u0441\u0442\u0430\u0442\u044c \u0434\u0438\u0435\u0442\u043e\u043b\u043e\u0433\u043e\u043c"
            : "Invitation to become a dietologist";
        string intro = isRu
            ? $"{clientName} \u043f\u0440\u0438\u0433\u043b\u0430\u0448\u0430\u0435\u0442 \u0432\u0430\u0441 \u0441\u0442\u0430\u0442\u044c \u0438\u0445 \u0434\u0438\u0435\u0442\u043e\u043b\u043e\u0433\u043e\u043c \u0432 FoodDiary. \u041d\u0430\u0436\u043c\u0438\u0442\u0435 \u043a\u043d\u043e\u043f\u043a\u0443 \u043d\u0438\u0436\u0435, \u0447\u0442\u043e\u0431\u044b \u043f\u0440\u0438\u043d\u044f\u0442\u044c \u043f\u0440\u0438\u0433\u043b\u0430\u0448\u0435\u043d\u0438\u0435."
            : $"{clientName} has invited you to become their dietologist on FoodDiary. Click the button below to accept the invitation.";
        string ctaLabel = isRu
            ? "\u041f\u0440\u0438\u043d\u044f\u0442\u044c \u043f\u0440\u0438\u0433\u043b\u0430\u0448\u0435\u043d\u0438\u0435"
            : "Accept Invitation";
        string footer = isRu
            ? "\u0415\u0441\u043b\u0438 \u0432\u044b \u043d\u0435 \u043e\u0436\u0438\u0434\u0430\u043b\u0438 \u044d\u0442\u043e \u043f\u0440\u0438\u0433\u043b\u0430\u0448\u0435\u043d\u0438\u0435, \u043f\u0440\u043e\u0441\u0442\u043e \u043f\u0440\u043e\u0438\u0433\u043d\u043e\u0440\u0438\u0440\u0443\u0439\u0442\u0435 \u043f\u0438\u0441\u044c\u043c\u043e."
            : "If you did not expect this invitation, you can ignore this email.";

        return (
            subject,
            BuildTemplate(WebUtility.HtmlEncode(subject), WebUtility.HtmlEncode(intro), WebUtility.HtmlEncode(ctaLabel),
                WebUtility.HtmlEncode(link), WebUtility.HtmlEncode(footer), WebUtility.HtmlEncode(brand), locale),
            $"{intro}\n\n{ctaLabel}: {link}\n\n{footer}");
    }

    private static string ApplyTemplateTokens(string value, string link, string brand, string clientName) {
        return Regex.Replace(value, "\\{\\{(?<token>link|brand|clientName)\\}\\}", match =>
            match.Groups["token"].Value.ToLowerInvariant() switch {
                "link" => link,
                "brand" => brand,
                _ => clientName,
            }, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.ExplicitCapture, TimeSpan.FromSeconds(1));
    }

    private static string BuildTemplate(string title, string intro, string ctaLabel, string ctaLink, string footer, string brand, string locale) {
        string copyLinkHint = string.Equals(locale, "ru", StringComparison.Ordinal)
            ? "Если кнопка не работает, скопируйте ссылку в браузер:"
            : "If the button doesn't work, copy and paste this link into your browser:";
        return $"""
         <!doctype html>
         <html lang="{locale}">
           <head>
             <meta charset="UTF-8">
             <meta name="viewport" content="width=device-width, initial-scale=1.0">
             <title>{title}</title>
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
                         <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;">{title}</h1>
                         <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#475569;">{intro}</p>
                         <table role="presentation" cellspacing="0" cellpadding="0">
                           <tr>
                             <td style="border-radius:10px;background:#2563eb;">
                               <a href="{ctaLink}" style="display:inline-block;padding:12px 20px;font-size:15px;color:#ffffff;text-decoration:none;font-weight:600;">
                                 {ctaLabel}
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
    }

    private async Task DispatchAsync(string toEmail, Guid invitationId, string subject, string htmlBody, string textBody,
        CancellationToken cancellationToken) {
        var message = new EmailMessage(
            options.FromAddress,
            options.FromName,
            [toEmail],
            subject,
            htmlBody,
            string.IsNullOrWhiteSpace(textBody) ? null : textBody, Purpose: TemplateKey, CorrelationId: invitationId.ToString("N"));

        await emailOutbox.EnqueueAsync(message, cancellationToken);
    }
}
