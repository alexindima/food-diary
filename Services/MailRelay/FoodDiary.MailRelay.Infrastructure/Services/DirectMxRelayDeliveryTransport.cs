using MailKit.Security;
using Microsoft.Extensions.Options;
using MimeKit;
using MimeKit.Utils;
using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;

namespace FoodDiary.MailRelay.Infrastructure.Services;

public sealed class DirectMxRelayDeliveryTransport(
    IOptions<DirectMxOptions> options,
    IMxResolver mxResolver,
    DkimSigningService dkimSigningService,
    TimeProvider timeProvider,
    ILogger<DirectMxRelayDeliveryTransport> logger,
    IDirectMxEndpointConnector? endpointConnector = null,
    IDirectMxSmtpClientFactory? smtpClientFactory = null) : IRelayDeliveryTransport {
    private static readonly TimeSpan HtmlToTextRegexTimeout = TimeSpan.FromSeconds(1);
    private readonly DirectMxOptions _options = options.Value;
    private readonly IDirectMxEndpointConnector _endpointConnector = endpointConnector ?? new DirectMxEndpointConnector();
    private readonly IDirectMxSmtpClientFactory _smtpClientFactory = smtpClientFactory ?? new DirectMxSmtpClientFactory();

    public async Task SendAsync(RelayEmailMessageRequest request, CancellationToken cancellationToken) {
        IGrouping<string, MailboxAddress>[] recipientsByDomain = [.. request.To
            .Select(static recipient => MailboxAddress.Parse(recipient))
            .GroupBy(static recipient => recipient.Domain, StringComparer.OrdinalIgnoreCase)];

        if (recipientsByDomain.Length > 1) {
            throw new InvalidOperationException("Direct MX delivery supports recipients from one domain per queued message to avoid partial cross-domain delivery.");
        }

        foreach (IGrouping<string, MailboxAddress> recipientGroup in recipientsByDomain) {
            await SendToDomainAsync(request, recipientGroup.Key, recipientGroup.ToArray(), cancellationToken);
        }
    }

    private async Task SendToDomainAsync(
        RelayEmailMessageRequest request,
        string domain,
        IReadOnlyList<MailboxAddress> recipients,
        CancellationToken cancellationToken) {
        IReadOnlyList<MxRecord> mxRecords = await mxResolver.ResolveAsync(domain, cancellationToken);
        Exception? lastError = null;

        foreach (MxRecord mxRecord in mxRecords) {
            cancellationToken.ThrowIfCancellationRequested();
            IDirectMxSmtpClient client = _smtpClientFactory.Create();
            await using var session = new SmtpDeliverySession(client, logger);
            try {
                await ConnectAsync(client, mxRecord.Host, cancellationToken);
            } catch (Exception ex) {
                // A local connection deadline can use the next MX. Caller cancellation cannot.
                cancellationToken.ThrowIfCancellationRequested();
                lastError = ex;
                logger.LogWarning(
                    "Direct MX delivery to {Domain} via {MxHost} failed. ErrorType={ErrorType}",
                    domain,
                    mxRecord.Host,
                    ex.GetType().Name);
                continue;
            }

            // Once submission starts the outcome can be ambiguous. Only the durable queue
            // may retry with its stable Message-Id and remaining attempt budget.
            using MimeMessage message = CreateMessage(request, recipients);
            await session.SendAsync(
                token => client.SendAsync(message, token),
                token => client.DisconnectAsync(quit: true, token),
                cancellationToken);
            return;
        }

        throw new InvalidOperationException($"Direct MX delivery to '{domain}' failed for every MX host.", lastError);
    }

    private async Task ConnectAsync(
        IDirectMxSmtpClient client,
        string mxHost,
        CancellationToken cancellationToken) {
        SecureSocketOptions secureSocketOptions = _options.UseStartTlsWhenAvailable
            ? SecureSocketOptions.StartTlsWhenAvailable
            : SecureSocketOptions.None;

        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(_options.ConnectTimeoutSeconds), timeProvider);
        using var linkedToken = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, timeout.Token);

        if (!string.IsNullOrWhiteSpace(_options.LocalDomain)) {
            client.LocalDomain = _options.LocalDomain;
        }

        Socket socket = await _endpointConnector.ConnectAsync(mxHost, _options.Port, linkedToken.Token);
        try {
            await client.ConnectAsync(socket, mxHost, _options.Port, secureSocketOptions, linkedToken.Token);
        } catch {
            socket.Dispose();
            throw;
        }
    }

    private MimeMessage CreateMessage(RelayEmailMessageRequest request, IReadOnlyList<MailboxAddress> recipients) {
        var message = new MimeMessage();
        message.From.Add(new MailboxAddress(request.FromName, request.FromAddress));
        message.Subject = request.Subject;
        MailRelayReplyHeaders.Apply(message, request);
        message.To.AddRange(recipients);
        message.Body = CreateBody(request);
        message.Date = timeProvider.GetUtcNow();
        message.MessageId = request.MessageId ?? MimeUtils.GenerateMessageId();

        if (dkimSigningService.IsEnabled) {
            dkimSigningService.Sign(message);
        }

        return message;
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
