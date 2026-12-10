using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public static class AdminMailInboxErrors {
    public static Error MessageNotFound(Guid id) => new(
        "MailInbox.MessageNotFound",
        $"Mail inbox message with ID {id} was not found.",
        Kind: ErrorKind.NotFound);

    public static Error ReplyUnavailable => new(
        "MailInbox.ReplyUnavailable",
        "This message has no unambiguous reply address or receiving mailbox.",
        Kind: ErrorKind.Conflict);
}
