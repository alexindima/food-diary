using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using Microsoft.AspNetCore.DataProtection;

namespace FoodDiary.Modules.Export.Infrastructure.Services;

public abstract class CycleExportCodeStore(IDataProtectionProvider protection, TimeProvider clock) : ICycleExportCodeStore {
    private protected static readonly TimeSpan SendWindow = TimeSpan.FromHours(1);
    private static readonly TimeSpan Cooldown = TimeSpan.FromSeconds(ICycleExportCodeStore.ResendAfterSeconds);
    private static readonly TimeSpan Lifetime = TimeSpan.FromSeconds(ICycleExportCodeStore.LifetimeSeconds);
    private readonly IDataProtector _protector = protection.CreateProtector("FoodDiary.CycleExport.Confirmation.v1");
    private protected DateTimeOffset UtcNow => clock.GetUtcNow();

    // Keep the rolling send budget even after redemption, revocation or exhausting attempts.
    private protected sealed record State(Guid ChallengeId, byte[]? Proof, int AttemptsLeft, DateTimeOffset[] Sends) {
        public State ClearProof() => this with { Proof = null, AttemptsLeft = 0 };
    }

    private protected abstract Task<bool> UpdateAsync(
        Guid userId, Func<State?, (State? Next, bool Accepted)> update, CancellationToken cancellationToken);

    public Task<bool> TryIssueAsync(
        Guid userId, Guid challengeId, string binding, string code, CancellationToken cancellationToken) =>
        UpdateAsync(userId, current => {
            DateTimeOffset now = UtcNow;
            if (current is not null && now - current.Sends[^1] < Cooldown) {
                return (null, false);
            }

            DateTimeOffset[] recent = current?.Sends.Where(sent => now - sent < SendWindow).ToArray() ?? [];
            if (recent.Length >= ICycleExportCodeStore.MaxSendsPerHour) {
                return (null, false);
            }

            byte[] proof = _protector.Protect(SerializeProof(userId, challengeId, binding, code));
            return (new State(challengeId, proof, ICycleExportCodeStore.MaxAttempts, [.. recent, now]), true);
        }, cancellationToken);

    public Task<bool> TryConsumeAsync(
        Guid userId, Guid challengeId, string binding, string code, CancellationToken cancellationToken) =>
        UpdateAsync(userId, current => {
            if (current?.Proof is null || current.ChallengeId != challengeId) {
                return (null, false);
            }

            if (UtcNow - current.Sends[^1] >= Lifetime) {
                return (current.ClearProof(), false);
            }

            bool accepted;
            try {
                byte[] expected = _protector.Unprotect(current.Proof);
                accepted = CryptographicOperations.FixedTimeEquals(expected, SerializeProof(userId, challengeId, binding, code));
            } catch (CryptographicException) {
                return (current.ClearProof(), false);
            }

            State next = accepted || current.AttemptsLeft <= 1
                ? current.ClearProof()
                : current with { AttemptsLeft = current.AttemptsLeft - 1 };
            return (next, accepted);
        }, cancellationToken);

    public Task RevokeAsync(Guid userId, Guid challengeId, CancellationToken cancellationToken) =>
        UpdateAsync(userId, current => current?.ChallengeId == challengeId && current.Proof is not null
            ? (current.ClearProof(), true)
            : (null, false), cancellationToken);

    private static byte[] SerializeProof(Guid userId, Guid challengeId, string binding, string code) =>
        JsonSerializer.SerializeToUtf8Bytes(new { userId, challengeId, binding, code });
}
