using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessagePage;

public sealed record GetAdminMailInboxMessagePageQuery(int Page = 1, int Limit = 50, string? Recipient = null, string? Category = null, bool? Unread = null, DateTimeOffset? FromUtc = null, DateTimeOffset? ToUtc = null, string? Search = null, string? FromAddress = null, Guid? Id = null, IReadOnlyCollection<string>? ExcludeRecipients = null, string? Sort = null)
    : IQuery<Result<AdminMailInboxMessagePageModel>>;

