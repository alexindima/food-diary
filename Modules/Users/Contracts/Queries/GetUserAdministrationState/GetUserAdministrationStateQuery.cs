using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationState;

public sealed record GetUserAdministrationStateQuery(UserId? UserId = null, string? Email = null)
    : IRequest<UserAdministrationStateModel?>;
