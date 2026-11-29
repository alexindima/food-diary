using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Admin.Application.Mappings;

internal static class AdminMcpOperationMappings {
    internal static AdminMcpUserModel ToMcpModel(this UserAdministrationStateModel user) =>
        new(user.UserId.Value, user.Email, user.IsActive, user.ManualPremiumEndsAtUtc);

    internal static AdminMcpOperationReadModel ToReadModel(this AdminMcpOperation operation) =>
        new(operation.Id, operation.TargetUserId, operation.TargetEmail, operation.TargetWasActive, operation.TargetSecurityVersion,
            operation.TargetManualPremiumEndsAtUtc, operation.Reason, operation.PremiumEndsAtUtc, operation.ExpiresAtUtc, operation.AppliedAtUtc,
            operation.IsStale);

    internal static AdminMcpOperationStatus GetStatus(this AdminMcpOperationReadModel operation, DateTimeOffset now) {
        if (operation.AppliedAtUtc is not null) {
            return AdminMcpOperationStatus.Applied;
        }
        if (operation.IsStale) {
            return AdminMcpOperationStatus.Stale;
        }
        return operation.ExpiresAtUtc <= now ? AdminMcpOperationStatus.Expired : AdminMcpOperationStatus.Pending;
    }

    internal static bool MatchesTarget(this AdminMcpOperationReadModel operation, UserAdministrationStateModel? target) =>
        target is not null && target.SecurityVersion == operation.TargetSecurityVersion
        && target.IsActive == operation.TargetWasActive && target.ManualPremiumEndsAtUtc == operation.TargetManualPremiumEndsAtUtc
        && string.Equals(target.Email, operation.TargetEmail, StringComparison.Ordinal)
        && (operation.PremiumEndsAtUtc is not null || !target.IsOwner);

    internal static AdminMcpOperationModel ToMcpModel(this AdminMcpOperationReadModel operation, AdminMcpOperationStatus status,
        UserAdministrationStateModel? target = null) =>
        new(operation.Id,
            operation.PremiumEndsAtUtc.HasValue ? AdminMcpOperationKind.ExtendManualPremium : AdminMcpOperationKind.DeactivateAccount,
            status,
            new AdminMcpUserModel(operation.TargetUserId.Value, operation.TargetEmail, operation.TargetWasActive, operation.TargetManualPremiumEndsAtUtc),
            operation.Reason, operation.PremiumEndsAtUtc, operation.ExpiresAtUtc, operation.AppliedAtUtc) {
            AssignedPremiumAlreadyCoversRequestedEnd = status == AdminMcpOperationStatus.Pending && operation.PremiumEndsAtUtc is { } end
                && target is { HasAssignedPremium: true }
                && (target.AssignedPremiumEndsAtUtc is null || target.AssignedPremiumEndsAtUtc >= end),
        };
}
