namespace FoodDiary.Modules.Identity.PersistenceModel.Authentication;

public sealed class EmailLoginChallenge {
    public required string EmailHash { get; init; }
    public Guid ChallengeId { get; init; }
    public required string ProtectedProof { get; init; }
    public DateTime ExpiresAtUtc { get; init; }
    public DateTime ResendAfterUtc { get; init; }
    public int AttemptsLeft { get; init; }
    public DateTime WindowEndsAtUtc { get; init; }
    public int Sends { get; init; }
}
