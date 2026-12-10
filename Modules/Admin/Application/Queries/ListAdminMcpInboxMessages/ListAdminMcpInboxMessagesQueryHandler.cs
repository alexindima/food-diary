using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessagePage;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.ListAdminMcpInboxMessages;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.ListAdminMcpInboxMessages;

public sealed class ListAdminMcpInboxMessagesQueryHandler(ISender sender)
    : IRequestHandler<ListAdminMcpInboxMessagesQuery, Result<AdminMcpInboxMessagePage>> {
    public async Task<Result<AdminMcpInboxMessagePage>> Handle(ListAdminMcpInboxMessagesQuery request, CancellationToken cancellationToken) {
        if (request.Page is < 1 or > PaginationPolicy.MaxPageNumber) {
            return Result.Failure<AdminMcpInboxMessagePage>(Errors.Validation.Invalid("page", "Page must be between 1 and 10000."));
        }
        if (request.Limit is < 1 or > 50) {
            return Result.Failure<AdminMcpInboxMessagePage>(Errors.Validation.Invalid("limit", "Limit must be between 1 and 50."));
        }

        Result<AdminMailInboxMessagePageModel> result = await sender.Send(new GetAdminMailInboxMessagePageQuery(
            request.Page, request.Limit, Recipient: request.Recipient, Unread: request.Unread,
            FromUtc: request.FromUtc, ToUtc: request.ToUtc, Search: request.Subject, FromAddress: request.FromAddress), cancellationToken);
        if (result.IsFailure) {
            return Result.Failure<AdminMcpInboxMessagePage>(result.Error);
        }

        return Result.Success(new AdminMcpInboxMessagePage(
            [.. result.Value.Items.Select(static message => new AdminMcpInboxMessageSummary(
                message.Id, message.FromAddress, message.ToRecipients, message.Subject, message.Category,
                message.ReceivedAtUtc, message.ReadAtUtc))], result.Value.TotalItems));
    }
}
