using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public static class NotificationErrors {
    public static Error InvalidFeedRequest => new(
        "Notifications.InvalidFeedRequest", "Invalid notification scope, page size or cursor.", Kind: ErrorKind.Validation);

    public static Error FeedChanged => new(
        "Notifications.FeedChanged", "The notifications have changed. Refresh the inbox and try again.", Kind: ErrorKind.Conflict);

    // Preserve the established notification HTTP error while removing the foreign feature dependency.
    public static Error LegacyNotFound => new("Dietologist.InvitationNotFound", "Dietologist invitation was not found.", Kind: ErrorKind.NotFound);

    public static Error SubscriptionChanged => new(
        "Notifications.SubscriptionChanged",
        "The subscription has changed. Reload the device list.",
        Kind: ErrorKind.Conflict);

    public static Error TestScheduleCapacityExceeded() => new(
        "Notifications.TestScheduleCapacityExceeded",
        "Too many test notifications are already scheduled. Try again later.",
        Kind: ErrorKind.RateLimited);
}
