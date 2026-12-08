using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Admin.Presentation.Requests;

public sealed record GetAdminMailInboxUnreadSummaryHttpQuery {
    [FromQuery(Name = "mailboxes")]
    public string[]? Mailboxes { get; init; }

    [FromQuery(Name = "excludeRecipients")]
    public string[]? ExcludeRecipients { get; init; }
}
