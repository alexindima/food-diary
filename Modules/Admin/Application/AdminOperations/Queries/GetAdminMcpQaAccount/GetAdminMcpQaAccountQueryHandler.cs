using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.AdminOperations.Mappings;
using FoodDiary.Modules.Admin.Application.AdminOperations.Policies;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpQaAccount;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Queries.GetAdminMcpQaAccount;

public sealed class GetAdminMcpQaAccountQueryHandler(IAdminMcpQaAccountRepository accounts, TimeProvider clock)
    : IRequestHandler<GetAdminMcpQaAccountQuery, Result<AdminMcpQaAccountModel>> {
    public async Task<Result<AdminMcpQaAccountModel>> Handle(GetAdminMcpQaAccountQuery request, CancellationToken cancellationToken) {
        Result<UserId> actor = UserIdParser.Parse(request.ActorUserId, AdminMcpOperationErrors.InvalidActor);
        if (actor.IsFailure) {
            return UserIdParser.ToFailure<AdminMcpQaAccountModel>(actor);
        }

        AdminMcpQaAccountReadModel? account = await accounts.FindAsync(actor.Value, request.OperationId, cancellationToken);
        if (account is null) {
            return Result.Failure<AdminMcpQaAccountModel>(AdminMcpOperationErrors.NotFound);
        }
        AdminMcpOperationStatus status = AdminMcpOperationPolicy.GetQaAccountStatus(account.UserId, account.ExpiresAtUtc, clock.GetUtcNow());
        return Result.Success(account.ToMcpModel(status));
    }
}
