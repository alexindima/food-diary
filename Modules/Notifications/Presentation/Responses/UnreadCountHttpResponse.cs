namespace FoodDiary.Modules.Notifications.Presentation.Responses;

public sealed record UnreadCountHttpResponse(int Count, string Version = "");
