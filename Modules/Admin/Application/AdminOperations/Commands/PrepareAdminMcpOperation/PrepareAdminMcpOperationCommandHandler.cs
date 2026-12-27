using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Application.AdminOperations.Mappings;
using FoodDiary.Modules.Admin.Application.AdminOperations.Policies;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationState;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Commands.PrepareAdminMcpOperation;

public sealed class PrepareAdminMcpOperationCommandHandler(ISender users, IAdminMcpOperationRepository operations, TimeProvider clock)
    : ICommandHandler<PrepareAdminMcpOperationCommand, Result<AdminMcpOperationModel>> {
    public async Task<Result<AdminMcpOperationModel>> Handle(PrepareAdminMcpOperationCommand request, CancellationToken cancellationToken) {
        Result<UserId> actorId = UserIdParser.Parse(request.ActorUserId, AdminMcpOperationErrors.InvalidActor);
        if (actorId.IsFailure) {
            return UserIdParser.ToFailure<AdminMcpOperationModel>(actorId);
        }
        Result<UserId> targetId = UserIdParser.Parse(request.TargetUserId, Errors.Validation.Invalid("userId", "A target user ID is required."));
        if (targetId.IsFailure) {
            return UserIdParser.ToFailure<AdminMcpOperationModel>(targetId);
        }

        string? reason = request.Reason?.Trim();
        if (string.IsNullOrEmpty(reason) || reason.Length > AdminMcpOperation.MaximumReasonLength) {
            return Result.Failure<AdminMcpOperationModel>(Errors.Validation.Invalid("reason", "A reason of up to 500 characters is required."));
        }

        DateTimeOffset now = clock.GetUtcNow();
        DateTimeOffset? requestedEnd = request.PremiumEndsAtUtc?.ToUniversalTime();
        Error? requestError = AdminMcpPreparationPolicy.ValidateRequestedEnd(request.Kind, requestedEnd, now);
        if (requestError is not null) {
            return Result.Failure<AdminMcpOperationModel>(requestError);
        }

        UserAdministrationStateModel? target = await users.Send(new GetUserAdministrationStateQuery(targetId.Value), cancellationToken);
        if (target is null) {
            return Result.Failure<AdminMcpOperationModel>(UserErrors.NotFound(targetId.Value));
        }

        Error? targetError = AdminMcpPreparationPolicy.ValidateTarget(request.Kind, actorId.Value, target, requestedEnd);
        if (targetError is not null) {
            return Result.Failure<AdminMcpOperationModel>(targetError);
        }

        var operation = AdminMcpOperation.Prepare(actorId.Value, targetId.Value, target.Email, target.IsActive, target.SecurityVersion,
            target.ManualPremiumEndsAtUtc, reason, requestedEnd, AdminMcpPreparationPolicy.ApprovalDeadline(now, requestedEnd));
        await operations.AddAsync(operation, cancellationToken);
        AdminMcpOperationReadModel snapshot = operation.ToReadModel();
        return Result.Success(snapshot.ToMcpModel(AdminMcpOperationStatus.Pending,
            snapshot.IsCoveredByAssignedPremium(AdminMcpOperationStatus.Pending, target)));
    }
}
