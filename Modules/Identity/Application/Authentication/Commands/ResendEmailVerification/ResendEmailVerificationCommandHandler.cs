using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.ResendEmailVerification;

public sealed class ResendEmailVerificationCommandHandler(
    IUserAuthenticationIdentityService userIdentityService,
    IPasswordHasher passwordHasher,
    IEmailSender emailSender,
    TimeProvider dateTimeProvider,
    IAuthEmailSendLimiter limiter) : ICommandHandler<ResendEmailVerificationCommand, Result> {
    private static readonly TimeSpan ResendCooldown = TimeSpan.FromMinutes(1);

    public async Task<Result> Handle(ResendEmailVerificationCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(
            command.UserId,
            Errors.Validation.Invalid(nameof(command.UserId), "User id must not be empty."));
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        string emailToken = SecurityTokenGenerator.GenerateUrlSafeToken();
        string emailTokenHash = passwordHasher.Hash(emailToken);
        DateTime issuedAtUtc = dateTimeProvider.GetUtcNow().UtcDateTime;
        Result<UserEmailVerificationDeliveryModel?> issueResult = await userIdentityService
            .IssueEmailVerificationAsync(
                userIdResult.Value,
                emailTokenHash,
                issuedAtUtc.AddHours(24),
                issuedAtUtc,
                ResendCooldown,
                (email, token) => limiter.TryAcquireAsync(email, AuthEmailPurpose.EmailVerification, token),
                cancellationToken);
        if (issueResult.IsFailure) {
            return Result.Failure(issueResult.Error);
        }

        UserEmailVerificationDeliveryModel? delivery = issueResult.Value;
        if (delivery is null) {
            return Result.Success();
        }

        EmailVerificationMessage message = new(delivery.Email, delivery.UserId.ToString(), emailToken, delivery.Language, command.ClientOrigin);
        await emailSender.SendEmailVerificationAsync(message, cancellationToken);

        return Result.Success();
    }
}
