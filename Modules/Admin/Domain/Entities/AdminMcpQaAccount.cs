using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Domain.Entities;

public sealed class AdminMcpQaAccount {
    public const int MaximumSlots = 8;
    private static readonly TimeSpan DraftLifetime = TimeSpan.FromMinutes(15);

    public int Slot { get; private set; }
    public Guid OperationId { get; private set; }
    public UserId? ActorUserId { get; private set; }
    public UserId? UserId { get; private set; }
    public string Email { get; private set; } = string.Empty;
    public DateTimeOffset ExpiresAtUtc { get; private set; }
    public DateTimeOffset? AppliedAtUtc { get; private set; }

    private AdminMcpQaAccount() {
    }

    public static AdminMcpQaAccount Reserve(int slot, UserId actorUserId, DateTimeOffset now) {
        ArgumentOutOfRangeException.ThrowIfLessThan(slot, 1);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(slot, MaximumSlots);
        var account = new AdminMcpQaAccount { Slot = slot };
        account.Prepare(actorUserId, now);
        return account;
    }

    public bool IsAvailable(DateTimeOffset now) => UserId is null && ExpiresAtUtc <= now;

    public bool IsPending(DateTimeOffset now) => UserId is null && ExpiresAtUtc > now;

    public void Prepare(UserId actorUserId, DateTimeOffset now) {
        if (!IsAvailable(now)) {
            throw new InvalidOperationException("Only an unused or expired QA slot may be reserved.");
        }

        OperationId = Guid.NewGuid();
        ActorUserId = actorUserId;
        Email = $"fooddiary-qa-{OperationId:N}@example.invalid";
        ExpiresAtUtc = now.Add(DraftLifetime);
    }

    public void Apply(UserId userId, DateTimeOffset now) {
        if (!IsPending(now)) {
            throw new InvalidOperationException("Only a pending QA account may be applied.");
        }

        UserId = userId;
        AppliedAtUtc = now;
    }
}
