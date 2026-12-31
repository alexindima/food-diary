using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Services;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithEmailCode;

public sealed class LoginWithEmailCodeCommandHandler(
    IEmailLoginCodeStore codes,
    IUserAuthenticationIdentityService users,
    IAuthenticationTokenService tokens,
    TimeProvider clock) : ICommandHandler<LoginWithEmailCodeCommand, Result<EmailLoginAttempt>> {
    public async Task<Result<EmailLoginAttempt>> Handle(LoginWithEmailCodeCommand command, CancellationToken cancellationToken) {
        bool existingMiniAppLogin = command.ExistingAccountOnly &&
            command.ClientContext is { CredentialKind: AuthenticationCredentialKind.Bearer, AuthProvider: "email-code" };
        if ((command.ClientContext.CredentialKind != AuthenticationCredentialKind.Browser && !existingMiniAppLogin) ||
            string.IsNullOrWhiteSpace(command.Email) || command.Code is not { Length: 6 } || !command.Code.All(char.IsAsciiDigit)) {
            return InvalidCode();
        }

        EmailLoginProof? proof = await codes.FindActiveAsync(command.Email, cancellationToken);
        // A code issued from the registration screen may still be active when recovery or linking starts.
        if (proof is null || (command.ExistingAccountOnly && proof.Target.UserId is null)) {
            return InvalidCode();
        }
        if (!proof.Matches(command.Code)) {
            await codes.RecordFailureAsync(proof, cancellationToken);
            return Result.Success(EmailLoginAttempt.Rejected);
        }
        if (!await codes.TryConsumeAsync(proof, cancellationToken)) {
            return InvalidCode();
        }
        if (command.ExpectedUserId is { } expected && proof.Target.UserId?.Value != expected) {
            return Result.Failure<EmailLoginAttempt>(IdentityErrors.ReauthenticationAccountMismatch);
        }

        Result<UserAuthenticationPrincipalModel> result = await users.AuthenticateEmailCodeAsync(
            proof.Target, clock.GetUtcNow().UtcDateTime, cancellationToken);
        if (result.IsFailure) {
            return InvalidCode();
        }

        IssuedAuthenticationTokens issued = await tokens.IssueFromPrincipalAsync(
            result.Value, cancellationToken, command.ClientContext, command.RememberMe);
        var session = new AuthenticationModel(issued.AccessToken, issued.RefreshToken, result.Value.User, issued.BrowserSession);
        return Result.Success(new EmailLoginAttempt(session));
    }

    private static Result<EmailLoginAttempt> InvalidCode() => Result.Failure<EmailLoginAttempt>(IdentityErrors.InvalidEmailLoginCode);
}
