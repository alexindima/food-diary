namespace FoodDiary.MailInbox.Application.Messages.Models;

public sealed record InboundMailUnreadSummary(long TotalUnread, long CommonUnread, IReadOnlyDictionary<string, long> ByMailbox);
