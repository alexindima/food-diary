using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.RequestEmailLoginCode;

public sealed record RequestEmailLoginCodeCommand(
    string Email,
    string? Language,
    bool ExistingAccountOnly = false) : ICommand<Result>, IAtomicCommand {
    public override string ToString() => nameof(RequestEmailLoginCodeCommand);
}
