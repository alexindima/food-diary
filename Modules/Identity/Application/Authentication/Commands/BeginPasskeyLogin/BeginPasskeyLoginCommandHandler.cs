using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Authentication.Services;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.BeginPasskeyLogin;

public sealed class BeginPasskeyLoginCommandHandler(IPasskeyProvider provider, PasskeyCeremonyService ceremony)
    : ICommandHandler<BeginPasskeyLoginCommand, Result<PasskeyOptions>> {
    public async Task<Result<PasskeyOptions>> Handle(BeginPasskeyLoginCommand command, CancellationToken cancellationToken) {
        var id = Guid.NewGuid();
        return await ceremony.StartAsync(id, provider.CreateLoginOptions(command.Origin, id), cancellationToken);
    }
}
