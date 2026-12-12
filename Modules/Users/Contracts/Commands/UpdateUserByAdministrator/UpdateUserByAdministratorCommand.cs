using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Mediator;

namespace FoodDiary.Modules.Users.Contracts.Commands.UpdateUserByAdministrator;

public sealed record UpdateUserByAdministratorCommand(
    UserAdminUpdateModel Request) : IRequest<Result<UserAdminReadModel>>, IRequiresTransaction;
