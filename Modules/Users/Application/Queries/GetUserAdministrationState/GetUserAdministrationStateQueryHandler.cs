using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationState;

namespace FoodDiary.Modules.Users.Application.Queries.GetUserAdministrationState;

public sealed class GetUserAdministrationStateQueryHandler(IUserAdminReadModelRepository repository)
    : IRequestHandler<GetUserAdministrationStateQuery, UserAdministrationStateModel?> {
    public Task<UserAdministrationStateModel?> Handle(GetUserAdministrationStateQuery request, CancellationToken cancellationToken) =>
        repository.GetAdministrationStateAsync(request.UserId, request.Email, cancellationToken);
}
