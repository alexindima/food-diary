using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Email.Queries.GetActiveEmailTemplate;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserForAdministration;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Services;

public sealed class AdminDiaryFeedbackDrafts(ISender sender, IDiaryFeedbackReceipts receipts, EmailOptions options) {
    internal const string Ready = "ready";
    internal const string Queued = "queued";
    private const string TemplateKey = "diary_feedback";

    internal async Task<Result<Draft>> PrepareAsync(UserId userId, CancellationToken cancellationToken) {
        UserAdminReadModel? user = await sender.Send(new GetUserForAdministrationQuery(userId), cancellationToken);
        if (user is null) {
            return Result.Failure<Draft>(UserErrors.NotFound(userId));
        }
        if (await receipts.ContainsAsync(userId, cancellationToken)) {
            return Result.Success(new Draft(new AdminDiaryFeedbackPreview(Queued)));
        }
        if (userId == SystemContentOwner.Id || !user.IsActive || user.DeletedAt is not null ||
            !user.IsEmailConfirmed || string.IsNullOrWhiteSpace(user.Email)) {
            return Result.Success(new Draft(new AdminDiaryFeedbackPreview("recipient_unavailable")));
        }

        string language = LanguageCode.FromPreferred(user.Language).Value;
        EmailTemplateContent? template = await sender.Send(new GetActiveEmailTemplateQuery(TemplateKey, language), cancellationToken);
        if (template is null) {
            return Result.Success(new Draft(new AdminDiaryFeedbackPreview("template_unavailable", Language: language)));
        }

        var message = new EmailMessage(options.FromAddress, options.FromName, [user.Email], template.Subject, template.HtmlBody, template.TextBody,
            Purpose: TemplateKey, ReplyTo: "feedback@fooddiary.club");
        string token = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new { userId, language, message })));
        return Result.Success(new Draft(new AdminDiaryFeedbackPreview(Ready, user.Email, language, message.Subject, message.HtmlBody, message.TextBody, token), message));
    }

    internal sealed record Draft(AdminDiaryFeedbackPreview Preview, EmailMessage? Message = null);
}
