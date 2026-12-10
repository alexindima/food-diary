namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminMcpInboxMessagePage(IReadOnlyList<AdminMcpInboxMessageSummary> Items, long TotalItems);
