using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Contracts.Errors;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.StartFacebook;

public sealed class StartFacebookCommandHandler(IFacebookAuthProvider provider)
    : ICommandHandler<StartFacebookCommand, Result<FacebookAuthorizationModel>> {
    public Task<Result<FacebookAuthorizationModel>> Handle(StartFacebookCommand command, CancellationToken cancellationToken) {
        if (!provider.IsEnabled) {
            return Task.FromResult(Result.Failure<FacebookAuthorizationModel>(IdentityErrors.FacebookUnavailable));
        }
        return Task.FromResult(string.IsNullOrWhiteSpace(command.State)
            ? Result.Failure<FacebookAuthorizationModel>(IdentityErrors.InvalidFacebookCredential)
            : Result.Success(new FacebookAuthorizationModel(provider.GetAuthorizationUrl(command.State), command.State)));
    }
}
