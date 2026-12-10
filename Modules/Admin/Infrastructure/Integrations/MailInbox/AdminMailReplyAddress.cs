using System.Text;
using FoodDiary.MailInbox.Client.Models;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using MimeKit;

namespace FoodDiary.Modules.Admin.Infrastructure.Integrations.MailInbox;

internal static class AdminMailReplyAddress {
    private static readonly string[] ReplyMailboxes = [
        "admin@fooddiary.club",
        "support@fooddiary.club",
        "feedback@fooddiary.club",
        "bugs@fooddiary.club",
    ];

    internal static AdminMailReplyAddressModel? Resolve(InboundMailMessageDetailsResponse message) {
        if (string.Equals(message.Category, "dmarc-report", StringComparison.Ordinal) ||
            message.ContentPurgedAtUtc is not null || string.IsNullOrEmpty(message.RawMime)) {
            return null;
        }

        string[] mailboxes = [.. message.ToRecipients
            .Where(static recipient => ReplyMailboxes.Contains(recipient, StringComparer.OrdinalIgnoreCase))
            .Distinct(StringComparer.OrdinalIgnoreCase)];
        if (mailboxes.Length != 1) {
            return null;
        }

        try {
            string rawMime = message.RawMime;
            int headerEnd = rawMime.IndexOf("\r\n\r\n", StringComparison.Ordinal);
            int separatorLength = 4;
            if (headerEnd < 0) {
                headerEnd = rawMime.IndexOf("\n\n", StringComparison.Ordinal);
                separatorLength = 2;
            }
            if (headerEnd < 0) {
                return null;
            }

            // Resolve only the address headers, without reparsing the body or attachments.
            using var stream = new MemoryStream(Encoding.UTF8.GetBytes(rawMime[..(headerEnd + separatorLength)]), writable: false);
            var headers = HeaderList.Load(stream);
            HeaderId target = headers.Contains(HeaderId.ReplyTo) ? HeaderId.ReplyTo : HeaderId.From;
            Header[] candidates = [.. headers.Where(header => header.Id == target)];
            if (candidates.Length != 1 || !InternetAddressList.TryParse(candidates[0].Value, out InternetAddressList? addresses) ||
                addresses.Count != 1 || addresses[0] is not MailboxAddress mailbox ||
                mailbox.Address.Length > 320 || !mailbox.Address.Contains('@', StringComparison.Ordinal)) {
                return null;
            }

            return new AdminMailReplyAddressModel(mailboxes[0].ToLowerInvariant(), mailbox.Address);
        } catch (FormatException) {
            return null;
        }
    }
}
