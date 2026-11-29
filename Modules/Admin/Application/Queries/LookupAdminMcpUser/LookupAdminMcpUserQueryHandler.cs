using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Mappings;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.LookupAdminMcpUser;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationState;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.LookupAdminMcpUser;

public sealed class LookupAdminMcpUserQueryHandler(ISender users) : IRequestHandler<LookupAdminMcpUserQuery, Result<AdminMcpUserModel>> {
    public async Task<Result<AdminMcpUserModel>> Handle(LookupAdminMcpUserQuery request, CancellationToken cancellationToken) {
        if (request.ActorUserId == Guid.Empty) {
            return Result.Failure<AdminMcpUserModel>(AdminMcpOperationErrors.InvalidActor);
        }

        string? email = request.Email?.Trim();
        if (string.IsNullOrEmpty(email)) {
            return Result.Failure<AdminMcpUserModel>(Errors.Validation.Invalid("email", "A complete email address is required."));
        }

        UserAdministrationStateModel? user = await users.Send(new GetUserAdministrationStateQuery(Email: email), cancellationToken);
        return user is null ? Result.Failure<AdminMcpUserModel>(UserErrors.NotFound()) : Result.Success(user.ToMcpModel());
    }
}
