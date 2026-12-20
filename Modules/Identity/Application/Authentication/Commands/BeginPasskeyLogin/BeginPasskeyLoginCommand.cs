using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;
using FoodDiary.Results;

namespace FoodDiary.Modules.Identity.Application.Authentication.Commands.BeginPasskeyLogin;

public sealed record BeginPasskeyLoginCommand(string Origin) : ICommand<Result<PasskeyOptions>>;
