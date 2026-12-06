using FoodDiary.Modules.Admin.Application.Queries.GetAdminOutgoingEmails;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Admin.Presentation.Requests;
using FoodDiary.Modules.Admin.Presentation.Responses;

namespace FoodDiary.Modules.Admin.Presentation.Mappings;

public static class AdminOutgoingEmailHttpMappings {
    public static GetAdminOutgoingEmailsQuery ToQuery(this GetAdminOutgoingEmailsHttpQuery query) =>
        new(query.Page, query.Limit, query.Purpose, query.Status, query.Recipient, query.FromUtc, query.ToUtc, query.Id, query.CorrelationId, query.Sort);

    public static AdminOutgoingEmailPageHttpResponse ToHttpResponse(this OutgoingEmailJournalPage page) =>
        new(page.Items.Select(x => new AdminOutgoingEmailHttpResponse(x.Id, x.Status, x.Purpose, x.FromAddress, x.To,
            x.Subject, x.CreatedAtUtc, x.SentAtUtc, x.AttemptCount, x.MaxAttempts, x.CorrelationId, x.TextBody, x.ContentHidden, x.ReplyTo, x.InReplyTo)).ToList(), page.TotalItems, page.StatusCounts);
}
