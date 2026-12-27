using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.AdminOperations.Mappings;
using FoodDiary.Modules.Admin.Application.AdminOperations.Policies;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpOperation;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationState;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Queries.GetAdminMcpOperation;

public sealed class GetAdminMcpOperationQueryHandler(IAdminMcpOperationRepository operations, ISender users, TimeProvider clock)
    : IRequestHandler<GetAdminMcpOperationQuery, Result<AdminMcpOperationModel>> {
    public async Task<Result<AdminMcpOperationModel>> Handle(GetAdminMcpOperationQuery request, CancellationToken cancellationToken) {
        Result<UserId> actorId = UserIdParser.Parse(request.ActorUserId, AdminMcpOperationErrors.InvalidActor);
        if (actorId.IsFailure) {
            return UserIdParser.ToFailure<AdminMcpOperationModel>(actorId);
        }

        AdminMcpOperationReadModel? operation = await operations.FindAsync(actorId.Value, request.OperationId, cancellationToken);
        if (operation is null) {
            return Result.Failure<AdminMcpOperationModel>(AdminMcpOperationErrors.NotFound);
        }

        AdminMcpOperationStatus status = operation.GetStatus(clock.GetUtcNow());
        if (status == AdminMcpOperationStatus.Pending) {
            UserAdministrationStateModel? target = await users.Send(new GetUserAdministrationStateQuery(operation.TargetUserId), cancellationToken);
            if (!operation.MatchesTarget(target)) {
                status = AdminMcpOperationStatus.Stale;
            }
            return Result.Success(operation.ToMcpModel(status, operation.IsCoveredByAssignedPremium(status, target)));
        }
        return Result.Success(operation.ToMcpModel(status));
    }
}
