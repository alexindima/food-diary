using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Users.Contracts.Commands.SetUserPasswordByAdministrator;

public sealed record SetUserPasswordByAdministratorCommand(
    UserId UserId,
    UserId ActorUserId,
    string NewPassword) : IRequest<Result>, IStagedCommand;
