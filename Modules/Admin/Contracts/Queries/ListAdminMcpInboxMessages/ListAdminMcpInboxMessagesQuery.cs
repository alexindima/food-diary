using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Contracts.Queries.ListAdminMcpInboxMessages;

public sealed record ListAdminMcpInboxMessagesQuery(
    int Page,
    int Limit,
    string? Recipient,
    string? Subject,
    string? FromAddress,
    bool? Unread,
    DateTimeOffset? FromUtc,
    DateTimeOffset? ToUtc) : IRequest<Result<AdminMcpInboxMessagePage>>;
