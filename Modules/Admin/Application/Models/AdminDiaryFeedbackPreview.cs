namespace FoodDiary.Modules.Admin.Application.Models;

public sealed record AdminDiaryFeedbackPreview(
    string Status,
    string? Recipient = null,
    string? Language = null,
    string? Subject = null,
    string? HtmlBody = null,
    string? TextBody = null,
    string? ConfirmationToken = null);
