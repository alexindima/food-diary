using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxUnreadSummary;

public sealed class GetAdminMailInboxUnreadSummaryQueryHandler(IAdminMailInboxReader reader)
    : IQueryHandler<GetAdminMailInboxUnreadSummaryQuery, Result<AdminMailInboxUnreadSummaryModel>> {
    public async Task<Result<AdminMailInboxUnreadSummaryModel>> Handle(GetAdminMailInboxUnreadSummaryQuery query, CancellationToken cancellationToken) =>
        Result.Success(await reader.GetUnreadSummaryAsync(query.Mailboxes, query.ExcludeRecipients, cancellationToken));
}
