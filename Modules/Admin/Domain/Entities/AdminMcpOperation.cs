using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Domain.Entities;

public sealed class AdminMcpOperation {
    public const int MaximumReasonLength = 500;

    public Guid Id { get; private set; }
    public UserId ActorUserId { get; private set; }
    public UserId TargetUserId { get; private set; }
    public string? TargetEmail { get; private set; }
    public bool TargetWasActive { get; private set; }
    public long TargetSecurityVersion { get; private set; }
    public DateTimeOffset? TargetManualPremiumEndsAtUtc { get; private set; }
    public string Reason { get; private set; } = string.Empty;
    public DateTimeOffset? PremiumEndsAtUtc { get; private set; }
    public DateTimeOffset ExpiresAtUtc { get; private set; }
    public DateTimeOffset? AppliedAtUtc { get; private set; }
    public bool IsStale { get; private set; }

    private AdminMcpOperation() {
    }

    public static AdminMcpOperation Prepare(
        UserId actorUserId, UserId targetUserId, string? targetEmail, bool targetWasActive, long targetSecurityVersion,
        DateTimeOffset? targetManualPremiumEndsAtUtc, string reason, DateTimeOffset? premiumEndsAtUtc, DateTimeOffset expiresAtUtc) =>
        new() {
            Id = Guid.NewGuid(),
            ActorUserId = actorUserId,
            TargetUserId = targetUserId,
            TargetEmail = targetEmail,
            TargetWasActive = targetWasActive,
            TargetSecurityVersion = targetSecurityVersion,
            TargetManualPremiumEndsAtUtc = targetManualPremiumEndsAtUtc,
            Reason = reason,
            PremiumEndsAtUtc = premiumEndsAtUtc,
            ExpiresAtUtc = expiresAtUtc,
        };

    public void MarkApplied(DateTimeOffset appliedAtUtc) => AppliedAtUtc = appliedAtUtc;

    public void MarkStale() => IsStale = true;
}
