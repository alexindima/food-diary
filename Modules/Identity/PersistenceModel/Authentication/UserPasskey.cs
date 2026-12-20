using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Identity.PersistenceModel.Authentication;

public sealed class UserPasskey {
    public const int MaxPerUser = 10;

    public Guid Id { get; init; }
    public required UserId UserId { get; init; }
    public int Slot { get; init; }
    public required string CredentialId { get; init; }
    public required byte[] PublicKey { get; init; }
    public uint SignatureCounter { get; init; }
    public required string Name { get; init; }
    public DateTime CreatedAtUtc { get; init; }
    public DateTime? LastUsedAtUtc { get; init; }
}
