using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Presentation.Responses;

namespace FoodDiary.Modules.Admin.Presentation.Mappings;

public static class AdminMailInboxHttpResponseMappings {
    extension(AdminMailInboxUnreadSummaryModel model) {
        public AdminMailInboxUnreadSummaryHttpResponse ToHttpResponse() =>
            new(model.TotalUnread, model.CommonUnread, model.ByMailbox);
    }

    extension(AdminMailInboxMessageSummaryModel model) {
        public AdminMailInboxMessageSummaryHttpResponse ToHttpResponse() {
            return new AdminMailInboxMessageSummaryHttpResponse(
                model.Id,
                model.FromAddress,
                model.ToRecipients,
                model.Subject,
                model.Category,
                model.Status,
                model.ReadAtUtc,
                model.ReceivedAtUtc,
                model.EnvelopeFromAddress,
                model.IsTrustedRelay);
        }
    }

    extension(AdminMailInboxMessageDetailsModel model) {
        public AdminMailInboxMessageDetailsHttpResponse ToHttpResponse() {
            return new AdminMailInboxMessageDetailsHttpResponse(
                model.Id,
                model.MessageId,
                model.FromAddress,
                model.ToRecipients,
                model.Subject,
                model.TextBody,
                model.HtmlBody,
                model.RawMime,
                model.Category,
                model.Status,
                model.ReadAtUtc,
                model.ReceivedAtUtc,
                model.ContentPurgedAtUtc,
                model.DmarcReport?.ToHttpResponse(),
                model.EnvelopeFromAddress,
                model.IsTrustedRelay,
                model.ReplyAddress is { } reply ? new AdminMailReplyAddressHttpResponse(reply.FromAddress, reply.ToAddress) : null);
        }
    }

    extension(AdminMailInboxDmarcReportModel model) {
        private AdminMailInboxDmarcReportHttpResponse ToHttpResponse() =>
            new(
                model.OrganizationName,
                model.ReportId,
                model.Domain,
                model.DateRangeStartUtc,
                model.DateRangeEndUtc,
                model.Records.Select(static record => record.ToHttpResponse()).ToArray(),
                model.IsSourceVerified);
    }

    extension(AdminMailInboxDmarcRecordModel model) {
        private AdminMailInboxDmarcRecordHttpResponse ToHttpResponse() =>
            new(
                model.SourceIp,
                model.Count,
                model.Disposition,
                model.Dkim,
                model.Spf,
                model.HeaderFrom,
                model.EnvelopeFrom,
                model.DkimDomain,
                model.DkimResult,
                model.SpfDomain,
                model.SpfResult);
    }
}
