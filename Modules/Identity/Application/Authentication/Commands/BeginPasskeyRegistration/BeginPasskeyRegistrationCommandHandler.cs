using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.BeginPasskeyRegistration;

public sealed class BeginPasskeyRegistrationCommandHandler(
    IPasskeyProvider provider,
    PasskeyCeremonyService ceremony,
    IPasskeyReadStore store,
    IUserAuthenticationIdentityService users,
    TimeProvider clock)
    : ICommandHandler<BeginPasskeyRegistrationCommand, Result<PasskeyOptions>> {
    public async Task<Result<PasskeyOptions>> Handle(BeginPasskeyRegistrationCommand command, CancellationToken cancellationToken) {
        if (!await ceremony.IsRecentAsync(command.Owner, cancellationToken)) {
            return Result.Failure<PasskeyOptions>(IdentityErrors.PasskeyReauthenticationRequired);
        }

        Result<UserAuthenticationPrincipalModel> principal = await users.GetAuthenticationPrincipalAsync(command.Owner.UserId, clock.GetUtcNow().UtcDateTime, cancellationToken);
        if (principal.IsFailure || principal.Value.User.MustChangePassword) {
            return Result.Failure<PasskeyOptions>(IdentityErrors.PasskeyRegistrationFailed);
        }

        IReadOnlyList<StoredPasskey> existing = await store.ListAsync(command.Owner.UserId, cancellationToken);
        string account = principal.Value.Email ?? principal.Value.User.Username ?? $"FoodDiary {command.Owner.UserId.Value.ToString("N")[..8]}";
        var id = Guid.NewGuid();
        PasskeyOptions? options = provider.CreateRegistrationOptions(command.Origin, id, command.Owner, account, existing);
        return await ceremony.StartAsync(id, options, cancellationToken);
    }
}
