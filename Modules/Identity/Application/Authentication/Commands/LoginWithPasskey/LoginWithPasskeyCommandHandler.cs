using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Services;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithPasskey;

public sealed class LoginWithPasskeyCommandHandler(
    PasskeyCeremonyService ceremony,
    IPasskeyProvider provider,
    IPasskeyStore store,
    IUserAuthenticationIdentityService users,
    IAuthenticationTokenService tokens,
    TimeProvider clock)
    : ICommandHandler<LoginWithPasskeyCommand, Result<AuthenticationModel>> {
    public async Task<Result<AuthenticationModel>> Handle(LoginWithPasskeyCommand command, CancellationToken cancellationToken) {
        if (command.ClientContext.CredentialKind != AuthenticationCredentialKind.Browser) {
            return Result.Failure<AuthenticationModel>(IdentityErrors.InvalidPasskey);
        }

        PasskeyChallengeState? state = await ceremony.ConsumeAsync(command.Proof, owner: null, cancellationToken);
        string? id = state is null ? null : provider.ReadCredentialId(command.Proof.CredentialJson);
        StoredPasskey? key = id is null ? null : await store.GetByCredentialIdAsync(id, cancellationToken);
        if (state is null || key is null) {
            return Result.Failure<AuthenticationModel>(IdentityErrors.InvalidPasskey);
        }

        uint? counter = await provider.VerifyLoginAsync(command.Proof, state, key, cancellationToken);
        if (counter is null) {
            return Result.Failure<AuthenticationModel>(IdentityErrors.InvalidPasskey);
        }
        if (command.ExpectedUserId is { } expected && expected != key.UserId.Value) {
            return Result.Failure<AuthenticationModel>(IdentityErrors.ReauthenticationAccountMismatch);
        }

        DateTime now = clock.GetUtcNow().UtcDateTime;
        if (!await store.TryUpdateUsageAsync(key, counter.Value, now, cancellationToken)) {
            return Result.Failure<AuthenticationModel>(IdentityErrors.InvalidPasskey);
        }

        Result<UserAuthenticationPrincipalModel> principal = await users.RecordAuthenticationAsync(key.UserId, now, cancellationToken);
        if (principal.IsFailure) {
            return Result.Failure<AuthenticationModel>(principal.Error);
        }

        IssuedAuthenticationTokens issued = await tokens.IssueFromPrincipalAsync(principal.Value, cancellationToken, command.ClientContext, command.RememberMe);
        return Result.Success(new AuthenticationModel(issued.AccessToken, issued.RefreshToken, principal.Value.User, issued.BrowserSession));
    }
}
