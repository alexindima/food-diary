using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Users.Contracts.Commands.CreateUserByAdministrator;

public sealed record CreateUserByAdministratorCommand(
    UserAdminCreateModel Request) : IRequest<Result<UserAdminReadModel>>, IStagedCommand;
