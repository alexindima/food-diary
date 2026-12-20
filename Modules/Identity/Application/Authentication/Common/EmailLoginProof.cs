using System.Security.Cryptography;
using System.Text;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Models;

namespace FoodDiary.Modules.Identity.Application.Authentication.Common;

public sealed record EmailLoginProof(Guid ChallengeId, UserEmailLoginTargetModel Target, string CodeHash) {
    public const int LifetimeMinutes = 10;
    public const int Attempts = 5;

    public static EmailLoginProof Create(UserEmailLoginTargetModel target, string code) {
        var id = Guid.NewGuid();
        return new EmailLoginProof(id, target, SecurityTokenGenerator.HashForStorage($"{id:N}:{code}"));
    }

    public bool Matches(string code) => SecurityTokenGenerator.VerifyFastStorageHash($"{ChallengeId:N}:{code}", CodeHash);

    // The mail worker can check the original account binding without sharing the API's protection keys.
    public static Guid DeliveryId(Guid challengeId, UserEmailLoginTargetModel target) {
        string binding = FormattableString.Invariant($"{challengeId:N}:{target.UserId?.Value:N}:{target.SecurityVersion}");
        byte[] hash = SHA256.HashData(Encoding.UTF8.GetBytes(binding));
        return new Guid(hash.AsSpan(0, 16));
    }

    public override string ToString() => nameof(EmailLoginProof);
}
