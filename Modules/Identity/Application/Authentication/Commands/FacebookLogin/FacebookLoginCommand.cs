using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Models;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.FacebookLogin;

public sealed record FacebookLoginCommand(string? Code, bool RememberMe, AuthenticationClientContext ClientContext) : ICommand<Result<AuthenticationModel>> {
    public override string ToString() => nameof(FacebookLoginCommand);
}
