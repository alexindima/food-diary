namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminMailInboxUnreadSummaryModel(long TotalUnread, long CommonUnread, IReadOnlyDictionary<string, long> ByMailbox);
