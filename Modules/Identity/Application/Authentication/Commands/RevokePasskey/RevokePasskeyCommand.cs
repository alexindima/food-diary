using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.RevokePasskey;

public sealed record RevokePasskeyCommand(PasskeyRegistration Owner, Guid Id) : ICommand<Result>, IAtomicCommand;
