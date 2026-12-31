using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;
using Microsoft.Extensions.Logging;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.RequestPasswordReset;

public sealed class RequestPasswordResetCommandHandler(
    IUserAuthenticationIdentityService userIdentityService,
    IEmailSender emailSender,
    TimeProvider dateTimeProvider,
    ILogger<RequestPasswordResetCommandHandler> logger,
    IAuthEmailSendLimiter limiter)
    : ICommandHandler<RequestPasswordResetCommand, Result> {
    private static readonly TimeSpan Cooldown = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan TokenLifetime = TimeSpan.FromHours(1);

    public async Task<Result> Handle(RequestPasswordResetCommand command, CancellationToken cancellationToken) {
        DateTime nowUtc = dateTimeProvider.GetUtcNow().UtcDateTime;
        string token = SecurityTokenGenerator.GenerateUrlSafeToken();
        UserPasswordResetIssueModel issue = await userIdentityService
            .IssuePasswordResetAsync(
                command.Email,
                token,
                nowUtc.Add(TokenLifetime),
                nowUtc,
                Cooldown,
                (email, token) => limiter.TryAcquireAsync(email, AuthEmailPurpose.PasswordReset, token),
                cancellationToken);
        if (issue.Status == UserPasswordResetIssueStatus.Throttled) {
            logger.LogInformation("Password reset request throttled by cooldown.");
        }

        if (issue.Status != UserPasswordResetIssueStatus.Issued || issue.Delivery is null) {
            return Result.Success();
        }

        UserPasswordResetDeliveryModel delivery = issue.Delivery;
        PasswordResetMessage message = new(
            delivery.Email,
            delivery.UserId.ToString(),
            token,
            delivery.Language,
            command.ClientOrigin);
        await emailSender.SendPasswordResetAsync(message, cancellationToken);

        return Result.Success();
    }
}
