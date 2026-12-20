using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.RegisterPasskey;

public sealed record RegisterPasskeyCommand(PasskeyRegistration Owner, PasskeyProof Proof, string Name) : ICommand<Result>, IAtomicCommand;
