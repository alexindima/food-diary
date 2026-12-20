namespace FoodDiary.Modules.Identity.PersistenceModel.Authentication;

public sealed class PasskeyChallenge {
    public Guid Id { get; init; }
    public DateTime ExpiresAtUtc { get; init; }
}
