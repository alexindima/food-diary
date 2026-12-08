using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxUnreadSummary;

public sealed record GetAdminMailInboxUnreadSummaryQuery(string[] Mailboxes, string[] ExcludeRecipients)
    : IQuery<Result<AdminMailInboxUnreadSummaryModel>>;
