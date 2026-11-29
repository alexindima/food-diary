using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.Mappings;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpQaAccount;
using FoodDiary.Modules.Users.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpQaAccount;

public sealed class GetAdminMcpQaAccountQueryHandler(IAdminMcpQaAccountRepository accounts, TimeProvider clock)
    : IRequestHandler<GetAdminMcpQaAccountQuery, Result<AdminMcpQaAccountModel>> {
    public async Task<Result<AdminMcpQaAccountModel>> Handle(GetAdminMcpQaAccountQuery request, CancellationToken cancellationToken) {
        Result<UserId> actor = UserIdParser.Parse(request.ActorUserId, AdminMcpOperationErrors.InvalidActor);
        if (actor.IsFailure) {
            return UserIdParser.ToFailure<AdminMcpQaAccountModel>(actor);
        }

        AdminMcpQaAccountReadModel? account = await accounts.FindAsync(actor.Value, request.OperationId, cancellationToken);
        return account is not null
            ? Result.Success(account.ToMcpModel(clock.GetUtcNow()))
            : Result.Failure<AdminMcpQaAccountModel>(AdminMcpOperationErrors.NotFound);
    }
}
