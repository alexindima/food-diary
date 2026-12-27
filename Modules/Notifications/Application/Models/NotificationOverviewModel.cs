namespace FoodDiary.Modules.Notifications.Application.Models;

public sealed record NotificationOverviewModel(IReadOnlyList<NotificationModel> Items, int UnreadCount);
