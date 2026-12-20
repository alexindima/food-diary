using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.RegisterPasskey;

public sealed class RegisterPasskeyCommandHandler(
    PasskeyCeremonyService ceremony,
    IPasskeyProvider provider,
    IPasskeyStore store,
    TimeProvider clock)
    : ICommandHandler<RegisterPasskeyCommand, Result> {
    public async Task<Result> Handle(RegisterPasskeyCommand command, CancellationToken cancellationToken) {
        if (!await store.TryLockSessionAsync(command.Owner.UserId, command.Owner.SessionId, cancellationToken) ||
            !await ceremony.IsRecentAsync(command.Owner, cancellationToken)) {
            return Result.Failure(IdentityErrors.PasskeyReauthenticationRequired);
        }

        PasskeyChallengeState? state = await ceremony.ConsumeAsync(command.Proof, command.Owner, cancellationToken);
        if (state is null || string.IsNullOrWhiteSpace(command.Name) || command.Name.Length > 100 || command.Name.Any(char.IsControl)) {
            return Result.Failure(IdentityErrors.PasskeyRegistrationFailed);
        }

        RegisteredPasskey? registered = await provider.VerifyRegistrationAsync(command.Proof, state, cancellationToken);
        if (registered is null) {
            return Result.Failure(IdentityErrors.PasskeyRegistrationFailed);
        }

        var key = new StoredPasskey(Guid.NewGuid(), command.Owner.UserId, registered.CredentialId, registered.PublicKey,
            registered.Counter, command.Name.Trim(), clock.GetUtcNow().UtcDateTime, LastUsedAtUtc: null);
        return await store.TryAddAsync(key, cancellationToken)
            ? Result.Success()
            : Result.Failure(IdentityErrors.PasskeyRegistrationFailed);
    }
}
