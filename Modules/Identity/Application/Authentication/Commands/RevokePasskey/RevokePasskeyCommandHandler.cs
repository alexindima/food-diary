using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.RevokePasskey;

public sealed class RevokePasskeyCommandHandler(PasskeyCeremonyService ceremony, IPasskeyStore store)
    : ICommandHandler<RevokePasskeyCommand, Result> {
    public async Task<Result> Handle(RevokePasskeyCommand command, CancellationToken cancellationToken) {
        if (!await store.TryLockSessionAsync(command.Owner.UserId, command.Owner.SessionId, cancellationToken) ||
            !await ceremony.IsRecentAsync(command.Owner, cancellationToken)) {
            return Result.Failure(IdentityErrors.PasskeyReauthenticationRequired);
        }

        // Deletion is idempotent and must not disclose another user's credentials.
        await store.TryRemoveAsync(command.Owner.UserId, command.Id, cancellationToken);
        return Result.Success();
    }
}
