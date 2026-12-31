using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Services;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.FacebookLogin;

public sealed class FacebookLoginCommandHandler(
    IFacebookAuthProvider provider,
    IUserAuthenticationIdentityService users,
    IPasswordHasher passwordHasher,
    IEmailSender emailSender,
    TimeProvider clock,
    IAuthenticationTokenService tokens,
    IAuthEmailSendLimiter limiter)
    : ICommandHandler<FacebookLoginCommand, Result<AuthenticationModel>> {
    public async Task<Result<AuthenticationModel>> Handle(FacebookLoginCommand command, CancellationToken cancellationToken) {
        if (!provider.IsEnabled) {
            return Result.Failure<AuthenticationModel>(IdentityErrors.FacebookUnavailable);
        }
        if (command.ClientContext.CredentialKind != AuthenticationCredentialKind.Browser || string.IsNullOrWhiteSpace(command.Code)) {
            return Result.Failure<AuthenticationModel>(IdentityErrors.InvalidFacebookCredential);
        }

        Result<FacebookIdentityPayload> proof = await provider.ExchangeAsync(command.Code, cancellationToken);
        if (proof.IsFailure) {
            return Result.Failure<AuthenticationModel>(proof.Error);
        }

        FacebookIdentityPayload profile = proof.Value;
        DateTime now = clock.GetUtcNow().UtcDateTime;
        string emailToken = SecurityTokenGenerator.GenerateUrlSafeToken();
        var identity = new UserFacebookAuthenticationModel(profile.AppId, profile.Subject, profile.Email,
            profile.FirstName, profile.LastName, passwordHasher.Hash(emailToken), now.AddHours(24));
        Result<UserAuthenticationPrincipalModel> result = await users.AuthenticateFacebookAsync(identity, now, cancellationToken);
        if (result.IsFailure) {
            return Result.Failure<AuthenticationModel>(result.Error);
        }

        UserAuthenticationPrincipalModel principal = result.Value;
        IssuedAuthenticationTokens issued = await tokens.IssueFromPrincipalAsync(
            principal, cancellationToken, command.ClientContext, command.RememberMe);
        if (principal.EmailVerificationDelivery is { } delivery &&
            await limiter.TryAcquireAsync(delivery.Email, AuthEmailPurpose.EmailVerification, cancellationToken)) {
            var message = new EmailVerificationMessage(delivery.Email, delivery.UserId.ToString("D"), emailToken, delivery.Language);
            await emailSender.SendEmailVerificationAsync(message, cancellationToken);
        }

        return Result.Success(new AuthenticationModel(issued.AccessToken, issued.RefreshToken, principal.User, issued.BrowserSession));
    }
}
