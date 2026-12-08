namespace FoodDiary.MailInbox.Presentation.Features.Messages.Responses;

public sealed record InboundMailUnreadSummaryHttpResponse(long TotalUnread, long CommonUnread, IReadOnlyDictionary<string, long> ByMailbox);
