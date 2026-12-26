using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Policies;

internal static class AdminMcpOperationPolicy {
    internal static AdminMcpOperationStatus GetStatus(this AdminMcpOperationReadModel operation, DateTimeOffset now) {
        if (operation.AppliedAtUtc is not null) {
            return AdminMcpOperationStatus.Applied;
        }
        return operation.IsStale ? AdminMcpOperationStatus.Stale : DraftStatus(operation.ExpiresAtUtc, now);
    }

    internal static AdminMcpOperationStatus GetQaAccountStatus(UserId? userId, DateTimeOffset expiresAtUtc, DateTimeOffset now) =>
        userId is not null ? AdminMcpOperationStatus.Applied : DraftStatus(expiresAtUtc, now);

    internal static bool MatchesTarget(this AdminMcpOperationReadModel operation, UserAdministrationStateModel? target) =>
        target is not null && target.SecurityVersion == operation.TargetSecurityVersion
        && target.IsActive == operation.TargetWasActive && target.ManualPremiumEndsAtUtc == operation.TargetManualPremiumEndsAtUtc
        && string.Equals(target.Email, operation.TargetEmail, StringComparison.Ordinal)
        && (operation.PremiumEndsAtUtc is not null || !target.IsOwner);

    internal static bool IsCoveredByAssignedPremium(this AdminMcpOperationReadModel operation, AdminMcpOperationStatus status,
        UserAdministrationStateModel? target) =>
        status == AdminMcpOperationStatus.Pending && operation.PremiumEndsAtUtc is { } end
        && target is { HasAssignedPremium: true }
        && (target.AssignedPremiumEndsAtUtc is null || target.AssignedPremiumEndsAtUtc >= end);

    private static AdminMcpOperationStatus DraftStatus(DateTimeOffset expiresAtUtc, DateTimeOffset now) =>
        expiresAtUtc <= now ? AdminMcpOperationStatus.Expired : AdminMcpOperationStatus.Pending;
}
