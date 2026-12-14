using MailKit;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.Extensions.Options;
using MimeKit;
using MimeKit.Utils;
using System.Net;
using System.Text.RegularExpressions;

namespace FoodDiary.MailRelay.Infrastructure.Services;

public sealed class SmtpRelayDeliveryTransport(
    IOptions<MailRelaySmtpOptions> options,
    DkimSigningService dkimSigningService,
    TimeProvider timeProvider,
    ILogger<SmtpRelayDeliveryTransport>? logger = null) : IRelayDeliveryTransport {
    private static readonly TimeSpan HtmlToTextRegexTimeout = TimeSpan.FromSeconds(1);
    private readonly MailRelaySmtpOptions _options = options.Value;

    public async Task SendAsync(RelayEmailMessageRequest request, CancellationToken cancellationToken) {
        using var message = new MimeMessage();
        message.From.Add(new MailboxAddress(request.FromName, request.FromAddress));
        message.Subject = request.Subject;
        MailRelayReplyHeaders.Apply(message, request);

        foreach (string recipient in request.To) {
            message.To.Add(MailboxAddress.Parse(recipient));
        }

        message.Body = CreateBody(request);
        message.Date = timeProvider.GetUtcNow();
        message.MessageId = request.MessageId ?? MimeUtils.GenerateMessageId();

        if (dkimSigningService.IsEnabled) {
            dkimSigningService.Sign(message);
        }

        var client = new SmtpClient();
        await using var session = new SmtpDeliverySession(client, logger);
        SecureSocketOptions secureSocketOptions = _options.UseSsl ? SecureSocketOptions.StartTls : SecureSocketOptions.None;
        await client.ConnectAsync(_options.Host, _options.Port, secureSocketOptions, cancellationToken);

        if (!string.IsNullOrWhiteSpace(_options.User)) {
            await client.AuthenticateAsync(_options.User, _options.Password, cancellationToken);
        }

        await session.SendAsync(
            token => client.SendAsync(message, token),
            token => client.DisconnectAsync(quit: true, token),
            cancellationToken);
    }

    private static MimeEntity CreateBody(RelayEmailMessageRequest request) {
        var bodyBuilder = new BodyBuilder {
            HtmlBody = request.HtmlBody,
            TextBody = !string.IsNullOrWhiteSpace(request.TextBody) ? request.TextBody : HtmlToText(request.HtmlBody),
        };

        return bodyBuilder.ToMessageBody();
    }

    private static string HtmlToText(string htmlBody) {
        if (string.IsNullOrWhiteSpace(htmlBody)) {
            return string.Empty;
        }

        string withoutTags = Regex.Replace(htmlBody, "<[^>]+>", " ", RegexOptions.None, HtmlToTextRegexTimeout);
        return WebUtility.HtmlDecode(withoutTags);
    }
}
