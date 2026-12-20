using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Services;

public sealed class PasskeyCeremonyService(
    IPasskeyProvider provider,
    IPasskeyStore store,
    IRefreshTokenSessionReadRepository sessions,
    TimeProvider clock) {
    public async Task<bool> IsRecentAsync(PasskeyRegistration owner, CancellationToken cancellationToken) {
        UserRefreshTokenSession? session = await sessions.GetByIdAsync(new RefreshTokenSessionId(owner.SessionId), cancellationToken);
        DateTime now = clock.GetUtcNow().UtcDateTime;
        return session is { IsActive: true, BrowserSecurityVersion: not null, AdminAccessExpiresAtUtc: null } &&
            session.UserId == owner.UserId && session.ExpiresAtUtc > now &&
            session.AuthProvider is "password" or "password-register" or "password-restore" or "google" or "telegram" or "telegram-login-widget" or "passkey" &&
            session.CreatedAtUtc <= now && now - session.CreatedAtUtc < TimeSpan.FromMinutes(10);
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
