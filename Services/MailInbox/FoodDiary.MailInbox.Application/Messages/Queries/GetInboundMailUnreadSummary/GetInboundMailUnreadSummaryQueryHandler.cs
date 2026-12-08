using FoodDiary.MailInbox.Application.Abstractions;
using FoodDiary.MailInbox.Application.Messages.Models;
using FoodDiary.Mediator;
using FoodDiary.Results;

namespace FoodDiary.MailInbox.Application.Messages.Queries.GetInboundMailUnreadSummary;

public sealed class GetInboundMailUnreadSummaryQueryHandler(IInboundMailStore store)
    : IRequestHandler<GetInboundMailUnreadSummaryQuery, Result<InboundMailUnreadSummary>> {
    public async Task<Result<InboundMailUnreadSummary>> Handle(GetInboundMailUnreadSummaryQuery request, CancellationToken cancellationToken) =>
        Result.Success(await store.GetUnreadSummaryAsync(request.Mailboxes, request.ExcludeRecipients, cancellationToken));
}
