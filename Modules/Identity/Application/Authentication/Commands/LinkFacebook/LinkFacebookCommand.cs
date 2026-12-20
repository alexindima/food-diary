using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.LinkFacebook;

public sealed record LinkFacebookCommand(UserId UserId, string? Code) : ICommand<Result<UserModel>> {
    public override string ToString() => nameof(LinkFacebookCommand);
}
