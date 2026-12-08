using FoodDiary.MailInbox.Application.Messages.Models;
using FoodDiary.Mediator;
using FoodDiary.Results;

namespace FoodDiary.MailInbox.Application.Messages.Queries.GetInboundMailUnreadSummary;

public sealed record GetInboundMailUnreadSummaryQuery(string[] Mailboxes, string[] ExcludeRecipients)
    : IRequest<Result<InboundMailUnreadSummary>>;
