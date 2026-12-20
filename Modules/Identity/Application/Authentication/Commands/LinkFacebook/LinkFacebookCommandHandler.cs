using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Contracts.Errors;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.LinkFacebook;

public sealed class LinkFacebookCommandHandler(IFacebookAuthProvider provider, IUserAuthenticationIdentityService users)
    : ICommandHandler<LinkFacebookCommand, Result<UserModel>> {
    public async Task<Result<UserModel>> Handle(LinkFacebookCommand command, CancellationToken cancellationToken) {
        if (!provider.IsEnabled) {
            return Result.Failure<UserModel>(IdentityErrors.FacebookUnavailable);
        }
        if (command.UserId.Value == Guid.Empty || string.IsNullOrWhiteSpace(command.Code)) {
            return Result.Failure<UserModel>(IdentityErrors.InvalidFacebookCredential);
        }

        Result<FacebookIdentityPayload> proof = await provider.ExchangeAsync(command.Code, cancellationToken);
        if (proof.IsFailure) {
            return Result.Failure<UserModel>(proof.Error);
        }

        FacebookIdentityPayload profile = proof.Value;
        return await users.LinkFacebookAsync(command.UserId, new UserFacebookAuthenticationModel(
            profile.AppId, profile.Subject, profile.Email, profile.FirstName, profile.LastName), cancellationToken);
    }
}
