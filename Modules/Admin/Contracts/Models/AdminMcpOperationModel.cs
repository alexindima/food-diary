namespace FoodDiary.Modules.Admin.Contracts.Models;

public sealed record AdminMcpOperationModel(
    Guid OperationId,
    AdminMcpOperationKind Kind,
    AdminMcpOperationStatus Status,
    AdminMcpUserModel Target,
    string Reason,
    DateTimeOffset? PremiumEndsAtUtc,
    DateTimeOffset ExpiresAtUtc,
    DateTimeOffset? AppliedAtUtc) {
    public bool AssignedPremiumAlreadyCoversRequestedEnd { get; init; }
}
