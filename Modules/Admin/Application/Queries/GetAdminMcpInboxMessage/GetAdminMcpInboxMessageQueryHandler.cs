using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminMailInboxMessageDetails;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpInboxMessage;
using FoodDiary.Results;
using MimeKit.Text;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpInboxMessage;

public sealed class GetAdminMcpInboxMessageQueryHandler(ISender sender)
    : IRequestHandler<GetAdminMcpInboxMessageQuery, Result<AdminMcpInboxMessage>> {
    private const int MaxPageCharacters = 16_000;

    public async Task<Result<AdminMcpInboxMessage>> Handle(GetAdminMcpInboxMessageQuery request, CancellationToken cancellationToken) {
        Result<AdminMailInboxMessageDetailsModel> result = await sender.Send(
            new GetAdminMailInboxMessageDetailsQuery(request.MessageId), cancellationToken);
        if (result.IsFailure) {
            return Result.Failure<AdminMcpInboxMessage>(result.Error);
        }

        AdminMailInboxMessageDetailsModel message = result.Value;
        string? text = ReadPlainText(message);
        int offset = request.TextOffset;
        int length = text?.Length ?? 0;
        if (offset < 0 || offset > length || (offset > 0 && offset < length && char.IsSurrogatePair(text!, offset - 1))) {
            return Result.Failure<AdminMcpInboxMessage>(Errors.Validation.Invalid("textOffset", "Use an offset returned by the previous read."));
        }

        int end = offset + Math.Min(length - offset, MaxPageCharacters);
        if (end < length && char.IsSurrogatePair(text!, end - 1)) {
            end--;
        }

        var summary = new AdminMcpInboxMessageSummary(message.Id, message.FromAddress, message.ToRecipients,
            message.Subject, message.Category, message.ReceivedAtUtc, message.ReadAtUtc);
        return Result.Success(new AdminMcpInboxMessage(summary, message.ReplyAddress?.ToAddress, message.ContentPurgedAtUtc,
            text?[offset..end], end < length ? end : null));
    }

    private static string? ReadPlainText(AdminMailInboxMessageDetailsModel message) {
        if (message.ContentPurgedAtUtc is not null) {
            return null;
        }
        if (!string.IsNullOrWhiteSpace(message.TextBody)) {
            return message.TextBody;
        }

        return string.IsNullOrWhiteSpace(message.HtmlBody)
            ? message.TextBody
            : new HtmlToText { OutputLinkUrls = false }.Convert(message.HtmlBody);
    }
}
