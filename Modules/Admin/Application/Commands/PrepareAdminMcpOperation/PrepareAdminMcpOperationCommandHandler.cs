using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Mappings;
using FoodDiary.Modules.Admin.Contracts.Commands.PrepareAdminMcpOperation;
using FoodDiary.Modules.Admin.Contracts.Errors;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserAdministrationState;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Commands.PrepareAdminMcpOperation;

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
        Error? requestError = ValidateRequestedEnd(request.Kind, requestedEnd, now);
        if (requestError is not null) {
            return Result.Failure<AdminMcpOperationModel>(requestError);
        }

        UserAdministrationStateModel? target = await users.Send(new GetUserAdministrationStateQuery(targetId.Value), cancellationToken);
        if (target is null) {
            return Result.Failure<AdminMcpOperationModel>(UserErrors.NotFound(targetId.Value));
        }

        Error? targetError = ValidateTarget(request.Kind, actorId.Value, target, requestedEnd);
        if (targetError is not null) {
            return Result.Failure<AdminMcpOperationModel>(targetError);
        }

        DateTimeOffset expiresAt = now.AddMinutes(10);
        if (requestedEnd is { } end && end < expiresAt) {
            expiresAt = end;
        }
        var operation = AdminMcpOperation.Prepare(actorId.Value, targetId.Value, target.Email, target.IsActive, target.SecurityVersion,
            target.ManualPremiumEndsAtUtc, reason, requestedEnd, expiresAt);
        await operations.AddAsync(operation, cancellationToken);
        return Result.Success(operation.ToReadModel().ToMcpModel(AdminMcpOperationStatus.Pending, target));
    }

    private static Error? ValidateRequestedEnd(AdminMcpOperationKind kind, DateTimeOffset? end, DateTimeOffset now) => kind switch {
        AdminMcpOperationKind.DeactivateAccount when end is null => null,
        AdminMcpOperationKind.DeactivateAccount => Errors.Validation.Invalid("premiumEndsAtUtc", "Deactivation does not accept a Premium date."),
        AdminMcpOperationKind.ExtendManualPremium when end > now => null,
        AdminMcpOperationKind.ExtendManualPremium => Errors.Validation.Invalid("premiumEndsAtUtc", "Premium must end in the future."),
        _ => Errors.Validation.Invalid("kind", "Unknown operation."),
    };

    private static Error? ValidateTarget(AdminMcpOperationKind kind, UserId actorId, UserAdministrationStateModel target, DateTimeOffset? end) {
        if (kind == AdminMcpOperationKind.ExtendManualPremium) {
            return end <= target.ManualPremiumEndsAtUtc
                ? Errors.Validation.Invalid("premiumEndsAtUtc", "The new end must be after the current manual Premium end.")
                : null;
        }
        if (target.IsOwner || target.UserId == actorId) {
            return Errors.Validation.Invalid("userId", "The owner and your own account cannot be deactivated.");
        }
        return target.IsActive ? null : Errors.Validation.Invalid("userId", "The account is already inactive.");
    }
}
