using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

public sealed class AssistantReceipt {
    public UserId UserId { get; private init; }
    public Guid OperationId { get; private init; }
    public DateTime ReservedAtUtc { get; private init; }
    public string PriceVersion { get; private init; } = string.Empty;
    public long Microusd { get; private set; }
    public int? InputTokens { get; private set; }
    public int? OutputTokens { get; private set; }
    public string? PromptVersion { get; private set; }
    public bool Published { get; private set; }
    public bool Settled { get; private set; }
    public bool Ambiguous { get; private set; }

    private AssistantReceipt() { }

    public AssistantReceipt(UserId owner, Guid operationId, DateTime now, string priceVersion, long reserved) {
        ArgumentOutOfRangeException.ThrowIfNegative(reserved);
        if (owner.Value == Guid.Empty || operationId == Guid.Empty) {
            throw new ArgumentException("An owner and operation are required.", nameof(operationId));
        }
        UserId = owner;
        OperationId = operationId;
        ReservedAtUtc = now;
        PriceVersion = priceVersion;
        Microusd = reserved;
    }

    public void Settle(bool published, bool ambiguous, long? actual, int? input, int? output, string? promptVersion) {
        if (Settled) {
            throw new InvalidOperationException("This operation was already settled.");
        }
        Published = published;
        Ambiguous = ambiguous || actual is null or < 0;
        Microusd = Ambiguous ? Microusd : actual!.Value;
        InputTokens = input;
        OutputTokens = output;
        PromptVersion = promptVersion;
        Settled = true;
    }
}
