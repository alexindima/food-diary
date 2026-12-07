namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminDiaryFeedbackPreviewHttpResponse(
    string Status, string? Recipient, string? Language, string? Subject, string? HtmlBody, string? TextBody, string? ConfirmationToken);
