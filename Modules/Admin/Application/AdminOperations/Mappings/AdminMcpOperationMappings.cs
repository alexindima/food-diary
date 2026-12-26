using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Domain.Entities;

namespace FoodDiary.Modules.Admin.Application.AdminOperations.Mappings;

internal static class AdminMcpOperationMappings {
    internal static AdminMcpOperationReadModel ToReadModel(this AdminMcpOperation operation) =>
        new(operation.Id, operation.TargetUserId, operation.TargetEmail, operation.TargetWasActive, operation.TargetSecurityVersion,
            operation.TargetManualPremiumEndsAtUtc, operation.Reason, operation.PremiumEndsAtUtc, operation.ExpiresAtUtc, operation.AppliedAtUtc,
            operation.IsStale);

    internal static AdminMcpOperationModel ToMcpModel(this AdminMcpOperationReadModel operation, AdminMcpOperationStatus status,
        bool assignedPremiumAlreadyCoversRequestedEnd = false) =>
        new(operation.Id,
            operation.PremiumEndsAtUtc.HasValue ? AdminMcpOperationKind.ExtendManualPremium : AdminMcpOperationKind.DeactivateAccount,
            status,
            new AdminMcpUserModel(operation.TargetUserId.Value, operation.TargetEmail, operation.TargetWasActive, operation.TargetManualPremiumEndsAtUtc),
            operation.Reason, operation.PremiumEndsAtUtc, operation.ExpiresAtUtc, operation.AppliedAtUtc) {
            AssignedPremiumAlreadyCoversRequestedEnd = assignedPremiumAlreadyCoversRequestedEnd,
        };
}
