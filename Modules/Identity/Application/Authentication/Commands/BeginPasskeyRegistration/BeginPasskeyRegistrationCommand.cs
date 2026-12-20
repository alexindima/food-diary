using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.BeginPasskeyRegistration;

public sealed record BeginPasskeyRegistrationCommand(PasskeyRegistration Owner, string Origin) : ICommand<Result<PasskeyOptions>>;
