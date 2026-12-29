using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

// A bounded, owner-only conversation. Monetary receipts have a separate lifetime.
public sealed class AssistantConversation {
    public UserId UserId { get; private init; }
    public long Revision { get; private set; }
    public string Content { get; private set; } = "{}";
    public string Allowance { get; private set; } = "{}";

    private AssistantConversation() { }

    public AssistantConversation(UserId owner) {
        if (owner.Value == Guid.Empty) {
            throw new ArgumentException("An owner is required.", nameof(owner));
        }
        UserId = owner;
    }

    // Reserving costs must not invalidate the owner's ability to revoke consent mid-request.
    public void Reserve(string allowance) {
        ArgumentException.ThrowIfNullOrWhiteSpace(allowance);
        Allowance = allowance;
    }

    public void Replace(string content, string allowance) {
        ArgumentException.ThrowIfNullOrWhiteSpace(content);
        ArgumentException.ThrowIfNullOrWhiteSpace(allowance);
        Content = content;
        Allowance = allowance;
        Revision = checked(Revision + 1);
    }
}
