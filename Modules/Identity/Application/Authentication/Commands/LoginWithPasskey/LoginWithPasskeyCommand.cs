using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Models;
using FoodDiary.Modules.Identity.Application.Authentication.Models;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.LoginWithPasskey;

public sealed record LoginWithPasskeyCommand(
    PasskeyProof Proof,
    AuthenticationClientContext ClientContext,
    bool RememberMe,
    Guid? ExpectedUserId) : ICommand<Result<AuthenticationModel>>, IAtomicCommand;
