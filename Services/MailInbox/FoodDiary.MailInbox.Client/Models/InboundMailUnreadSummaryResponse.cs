namespace FoodDiary.MailInbox.Client.Models;

public sealed record InboundMailUnreadSummaryResponse(long TotalUnread, long CommonUnread, IReadOnlyDictionary<string, long> ByMailbox);
