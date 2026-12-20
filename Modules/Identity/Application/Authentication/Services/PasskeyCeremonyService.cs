using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Services;

public sealed class PasskeyCeremonyService(
    IPasskeyProvider provider,
    IPasskeyStore store,
    IRefreshTokenSessionReadRepository sessions,
    IUserAuthenticationIdentityService users,
    TimeProvider clock) {
    public async Task<bool> IsRecentAsync(PasskeyRegistration owner, CancellationToken cancellationToken) {
        UserRefreshTokenSession? session = await sessions.GetByIdAsync(new RefreshTokenSessionId(owner.SessionId), cancellationToken);
        DateTime now = clock.GetUtcNow().UtcDateTime;
        if (session is not { IsActive: true, BrowserSecurityVersion: not null, AdminAccessExpiresAtUtc: null, ExpiresAtUtc: { } expires } ||
            session.UserId != owner.UserId || expires <= now || session.CreatedAtUtc > now || now - session.CreatedAtUtc >= TimeSpan.FromMinutes(10)) {
            return false;
        }

        if (session.AuthProvider is not "facebook") {
            return session.AuthProvider is "password" or "password-register" or "password-restore" or "google" or "telegram" or "telegram-login-widget" or "passkey";
        }

        // A Facebook registration can issue a browser session before the account email is verified.
        Result<UserAuthenticationPrincipalModel> principal = await users.GetAuthenticationPrincipalAsync(owner.UserId, now, cancellationToken);
        return principal.IsSuccess && principal.Value.UserId == owner.UserId &&
            principal.Value.User.IsEmailConfirmed && !string.IsNullOrWhiteSpace(principal.Value.Email);
    }

    public async Task<Result<PasskeyOptions>> StartAsync(Guid id, PasskeyOptions? options, CancellationToken cancellationToken) {
        if (options is null) {
            return Result.Failure<PasskeyOptions>(IdentityErrors.PasskeyRegistrationFailed);
        }

        await store.CreateChallengeAsync(id, clock.GetUtcNow().UtcDateTime.AddMinutes(5), cancellationToken);
        return Result.Success(options);
    }

    public async Task<PasskeyChallengeState?> ConsumeAsync(PasskeyProof proof, PasskeyRegistration? owner, CancellationToken cancellationToken) {
        PasskeyChallengeState? state = provider.ReadChallenge(proof, owner);
        return state is not null && await store.TryConsumeChallengeAsync(state.Id, clock.GetUtcNow().UtcDateTime, cancellationToken)
            ? state : null;
    }
}
