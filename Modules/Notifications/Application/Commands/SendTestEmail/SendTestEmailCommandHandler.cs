using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Notifications.Contracts.Commands.SendTestEmail;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using Microsoft.Extensions.Logging;

namespace FoodDiary.Modules.Notifications.Application.Commands.SendTestEmail;

public sealed class SendTestEmailCommandHandler(
    IUserEmailRecipientReader recipientReader,
    EmailOptions options,
    IEmailTransport transport,
    ILogger<SendTestEmailCommandHandler> logger) : IRequestHandler<SendTestEmailCommand, Result> {
    public async Task<Result> Handle(SendTestEmailCommand request, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(
            request.UserId,
            Errors.Validation.Invalid(nameof(request.UserId), "User id must not be empty."));
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        Result<UserEmailRecipientModel> recipient = await recipientReader.GetEmailRecipientAsync(userIdResult.Value, cancellationToken);
        if (recipient.IsFailure) {
            return Result.Failure(recipient.Error);
        }

        if (string.IsNullOrWhiteSpace(recipient.Value.Email)) {
            return Result.Failure(UserErrors.EmailRequired);
        }

        string locale = recipient.Value.Language?.Trim().StartsWith("ru", StringComparison.OrdinalIgnoreCase) == true ? "ru" : "en";
        try {
            EmailMessage message = TestEmailContent.Create(options, recipient.Value.Email, locale);
            await transport.SendAsync(message, cancellationToken);
            ApplicationEmailTelemetry.RecordEmailDispatch("dashboard_test_email", locale, "success");
            return Result.Success();
        } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
            throw;
        } catch (Exception ex) {
            ApplicationEmailTelemetry.RecordEmailDispatch("dashboard_test_email", locale, "failure", ex.GetType().Name);
            logger.LogWarning(ex, "Dashboard test email dispatch failed for user {UserId}.", request.UserId);
            return Result.Failure(Errors.Validation.Invalid("TestEmail", "Failed to send test email."));
        }
    }
}
