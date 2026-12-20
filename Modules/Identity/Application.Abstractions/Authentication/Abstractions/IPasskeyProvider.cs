using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;

namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Abstractions;

public interface IPasskeyProvider {
    PasskeyOptions? CreateLoginOptions(string origin, Guid challengeId);
    PasskeyOptions? CreateRegistrationOptions(string origin, Guid challengeId, PasskeyRegistration owner,
        string accountName, IReadOnlyList<StoredPasskey> existing);
    PasskeyChallengeState? ReadChallenge(PasskeyProof proof, PasskeyRegistration? owner);
    string? ReadCredentialId(string credentialJson);
    Task<RegisteredPasskey?> VerifyRegistrationAsync(PasskeyProof proof, PasskeyChallengeState challenge, CancellationToken cancellationToken);
    Task<uint?> VerifyLoginAsync(PasskeyProof proof, PasskeyChallengeState challenge, StoredPasskey key, CancellationToken cancellationToken);
}
