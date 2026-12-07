using FoodDiary.Modules.Admin.Application.Commands.QueueAdminDiaryFeedback;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminDiaryFeedbackPreview;
using FoodDiary.Modules.Admin.Presentation.Requests;
using FoodDiary.Modules.Admin.Presentation.Responses;

namespace FoodDiary.Modules.Admin.Presentation.Mappings;

internal static class AdminDiaryFeedbackHttpMappings {
    public static GetAdminDiaryFeedbackPreviewQuery ToDiaryFeedbackPreviewQuery(this Guid userId) => new(userId);

    public static QueueAdminDiaryFeedbackCommand ToCommand(this AdminDiaryFeedbackConfirmHttpRequest request, Guid userId, Guid actorUserId) =>
        new(userId, actorUserId, request.ConfirmationToken);

    public static AdminDiaryFeedbackPreviewHttpResponse ToHttpResponse(this AdminDiaryFeedbackPreview preview) =>
        new(preview.Status, preview.Recipient, preview.Language, preview.Subject, preview.HtmlBody, preview.TextBody, preview.ConfirmationToken);
}
