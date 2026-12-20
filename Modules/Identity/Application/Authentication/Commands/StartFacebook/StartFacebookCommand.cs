using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.StartFacebook;

public sealed record StartFacebookCommand(string State) : ICommand<Result<FacebookAuthorizationModel>> {
    public override string ToString() => nameof(StartFacebookCommand);
}
