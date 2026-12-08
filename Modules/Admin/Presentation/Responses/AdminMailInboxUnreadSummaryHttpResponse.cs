namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminMailInboxUnreadSummaryHttpResponse(long TotalUnread, long CommonUnread, IReadOnlyDictionary<string, long> ByMailbox);
