using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.AdminOperations.Mappings;
using FoodDiary.Modules.Admin.Application.AdminOperations.Policies;
using FoodDiary.Modules.Admin.Contracts.Commands.ConfirmAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Commands.SetUserManualPremiumGrant;
using FoodDiary.Modules.Users.Contracts.Commands.UpdateUserByAdministrator;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationState;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Commands.ConfirmAdminMcpOperation;

public sealed class ConfirmAdminMcpOperationCommandHandler(IAdminMcpOperationRepository operations, ISender users,
    IAuditLogger audit, TimeProvider clock)
    : ICommandHandler<ConfirmAdminMcpOperationCommand, Result<AdminMcpOperationModel>> {
    public async Task<Result<AdminMcpOperationModel>> Handle(ConfirmAdminMcpOperationCommand request, CancellationToken cancellationToken) {
        Result<UserId> actorId = UserIdParser.Parse(request.ActorUserId, AdminMcpOperationErrors.InvalidActor);
        if (actorId.IsFailure) {
            return UserIdParser.ToFailure<AdminMcpOperationModel>(actorId);
        }

        AdminMcpOperation? operation = await operations.FindForConfirmationAsync(actorId.Value, request.OperationId, cancellationToken);
        if (operation is null || (request.Premium is { } premium &&
            (operation.TargetUserId.Value != premium.TargetUserId || operation.PremiumEndsAtUtc != premium.EndsAt))) {
            return Result.Failure<AdminMcpOperationModel>(AdminMcpOperationErrors.NotFound);
        }

        AdminMcpOperationReadModel snapshot = operation.ToReadModel();
        AdminMcpOperationStatus status = snapshot.GetStatus(clock.GetUtcNow());
        if (status != AdminMcpOperationStatus.Pending) {
            return Result.Success(snapshot.ToMcpModel(status));
        }

        UserAdministrationStateModel? target = await users.Send(new GetUserAdministrationStateQuery(operation.TargetUserId), cancellationToken);
        if (!snapshot.MatchesTarget(target)) {
            return MarkStale(operation);
        }

        DateTimeOffset now = clock.GetUtcNow();
        if (operation.ExpiresAtUtc <= now) {
            return Result.Success(snapshot.ToMcpModel(AdminMcpOperationStatus.Expired));
        }

        Result result = operation.PremiumEndsAtUtc is { } end
            ? await users.Send(new SetUserManualPremiumGrantCommand(operation.TargetUserId, end, operation.Reason, operation.TargetSecurityVersion), cancellationToken)
            : await users.Send(new UpdateUserByAdministratorCommand(new UserAdminUpdateModel(operation.TargetUserId,
                IsActive: false, IsEmailConfirmed: null, Roles: null, Language: null, AiInputTokenLimit: null, AiOutputTokenLimit: null,
                operation.ActorUserId, now.UtcDateTime, operation.TargetSecurityVersion)), cancellationToken);
        if (result.IsFailure) {
            return string.Equals(result.Error.Code, UserErrors.AdministrationStateChanged.Code, StringComparison.Ordinal)
                || string.Equals(result.Error.Code, UserErrors.NotFound().Code, StringComparison.Ordinal)
                ? MarkStale(operation)
                : Result.Failure<AdminMcpOperationModel>(result.Error);
        }

        // PostgreSQL timestamps have microsecond precision. Return the same instant on replay.
        operation.MarkApplied(now.AddTicks(-(now.Ticks % TimeSpan.TicksPerMicrosecond)));
        string action = operation.PremiumEndsAtUtc switch {
            null => "admin.mcp.user.deactivate",
            _ when request.Premium is not null => "admin.mcp.user.premium.apply",
            _ => "admin.mcp.user.premium.extend",
        };
        audit.Log(action, operation.ActorUserId, "User", operation.TargetUserId.ToString(), $"operationId={operation.Id}");
        return Result.Success(operation.ToReadModel().ToMcpModel(AdminMcpOperationStatus.Applied));
    }

    private static Result<AdminMcpOperationModel> MarkStale(AdminMcpOperation operation) {
        operation.MarkStale();
        return Result.Success(operation.ToReadModel().ToMcpModel(AdminMcpOperationStatus.Stale));
    }
}
