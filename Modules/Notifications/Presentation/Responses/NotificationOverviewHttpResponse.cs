namespace FoodDiary.Modules.Notifications.Presentation.Responses;

public sealed record NotificationOverviewHttpResponse(IReadOnlyList<NotificationHttpResponse> Items, int UnreadCount);
