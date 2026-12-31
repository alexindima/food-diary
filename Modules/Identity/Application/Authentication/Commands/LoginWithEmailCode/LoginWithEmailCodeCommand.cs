using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithEmailCode;

public sealed record LoginWithEmailCodeCommand(
    string Email,
    string Code,
    AuthenticationClientContext ClientContext,
    bool RememberMe,
    Guid? ExpectedUserId,
    bool ExistingAccountOnly = false) : ICommand<Result<EmailLoginAttempt>>, IAtomicCommand {
    public override string ToString() => nameof(LoginWithEmailCodeCommand);
}
