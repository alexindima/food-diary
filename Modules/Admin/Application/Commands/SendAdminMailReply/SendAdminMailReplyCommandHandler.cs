using System.Net;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.SendAdminMailReply;

public sealed class SendAdminMailReplyCommandHandler(IAdminMailInboxReader reader, IEmailTransport transport)
    : IRequestHandler<SendAdminMailReplyCommand, Result> {
    public async Task<Result> Handle(SendAdminMailReplyCommand request, CancellationToken cancellationToken) {
        AdminMailInboxMessageDetailsModel? message = await reader.GetMessageAsync(request.Id, cancellationToken);
        if (message is null) {
            return Result.Failure(AdminMailInboxErrors.MessageNotFound(request.Id));
        }
        if (message.ReplyAddress is not { } address) {
            return Result.Failure(AdminMailInboxErrors.ReplyUnavailable);
        }

        string text = request.TextBody.Trim();
        string html = "<div>" + WebUtility.HtmlEncode(text).ReplaceLineEndings("<br>") + "</div>";
        string? messageId = message.MessageId;
        if (messageId is { Length: > 998 } || messageId?.Contains('\r', StringComparison.Ordinal) == true ||
            messageId?.Contains('\n', StringComparison.Ordinal) == true) {
            messageId = null;
        }

        await transport.SendAsync(new EmailMessage(
            address.FromAddress, "FoodDiary", [address.ToAddress], ReplySubject(message.Subject), html, text,
            IdempotencyKey: $"mail-reply:{request.Id:N}:{request.SubmissionId:N}",
            Purpose: "admin_mail_reply", InReplyTo: messageId, CorrelationId: request.Id.ToString()), cancellationToken);
        return Result.Success();
    }

    private static string ReplySubject(string? original) {
        string subject = original?.ReplaceLineEndings(" ").Trim() ?? string.Empty;
        if (subject.Length == 0) {
            return "Re: (no subject)";
        }
        string reply = subject.StartsWith("Re:", StringComparison.OrdinalIgnoreCase) ? subject : "Re: " + subject;
        const int limit = 998;
        return reply.Length <= limit ? reply : reply[..(char.IsHighSurrogate(reply[limit - 1]) ? limit - 1 : limit)];
    }
}
