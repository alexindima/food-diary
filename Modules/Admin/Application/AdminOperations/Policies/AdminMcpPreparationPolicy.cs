using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Policies;

internal static class AdminMcpPreparationPolicy {
    internal static DateTimeOffset ApprovalDeadline(DateTimeOffset now, DateTimeOffset? requestedEnd) {
        DateTimeOffset expiresAt = now.AddMinutes(10);
        return requestedEnd is { } end && end < expiresAt ? end : expiresAt;
    }

    internal static Error? ValidateRequestedEnd(AdminMcpOperationKind kind, DateTimeOffset? end, DateTimeOffset now) => kind switch {
        AdminMcpOperationKind.DeactivateAccount when end is null => null,
        AdminMcpOperationKind.DeactivateAccount => Errors.Validation.Invalid("premiumEndsAtUtc", "Deactivation does not accept a Premium date."),
        AdminMcpOperationKind.ExtendManualPremium when end > now => null,
        AdminMcpOperationKind.ExtendManualPremium => Errors.Validation.Invalid("premiumEndsAtUtc", "Premium must end in the future."),
        _ => Errors.Validation.Invalid("kind", "Unknown operation."),
    };

    internal static Error? ValidateTarget(AdminMcpOperationKind kind, UserId actorId, UserAdministrationStateModel target, DateTimeOffset? end) {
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
