using System.Security.Cryptography;
using System.Text.Json;
using FoodDiary.Modules.Identity.Application.Authentication.Common;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.PersistenceModel.Authentication;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Identity.Infrastructure.Persistence.Authentication;

public sealed class EmailLoginCodeStore(
    IdentityDbContext context,
    IDataProtectionProvider protection,
    TimeProvider clock,
    Func<CancellationToken, Task> synchronizeTransactionAsync) : IEmailLoginCodeStore {
    private const int MaxSendsPerHour = 5;
    private readonly IDataProtector _protector = protection.CreateProtector("FoodDiary.EmailLoginCode.v1");

    public async Task<bool> TryIssueAsync(EmailLoginProof proof, CancellationToken cancellationToken) {
        await JoinTransactionAsync(cancellationToken);
        string key = EmailHash(proof.Target.Email);
        string payload = Protector(key, proof.ChallengeId).Protect(JsonSerializer.Serialize(proof));
        DateTime now = clock.GetUtcNow().UtcDateTime;

        // Retain the send budget across successful logins, exhausted attempts and short-lived codes.
        await context.EmailLoginChallenges.AsNoTracking()
            .Where(row => row.WindowEndsAtUtc <= now && row.ExpiresAtUtc <= now)
            .OrderBy(row => row.WindowEndsAtUtc).ThenBy(row => row.EmailHash)
            .Take(32).ExecuteDeleteAsync(cancellationToken);
        int written = await context.Database.ExecuteSqlAsync($"""
            INSERT INTO "EmailLoginChallenges" AS current_code
              ("EmailHash", "ChallengeId", "ProtectedProof", "ExpiresAtUtc", "ResendAfterUtc", "AttemptsLeft", "WindowEndsAtUtc", "Sends")
            VALUES ({key}, {proof.ChallengeId}, {payload}, {now.AddMinutes(EmailLoginProof.LifetimeMinutes)},
                    {now.AddMinutes(1)}, {EmailLoginProof.Attempts}, {now.AddHours(1)}, 1)
            ON CONFLICT ("EmailHash") DO UPDATE SET
              "ChallengeId" = EXCLUDED."ChallengeId",
              "ProtectedProof" = EXCLUDED."ProtectedProof",
              "ExpiresAtUtc" = EXCLUDED."ExpiresAtUtc",
              "ResendAfterUtc" = EXCLUDED."ResendAfterUtc",
              "AttemptsLeft" = EXCLUDED."AttemptsLeft",
              "WindowEndsAtUtc" = CASE WHEN current_code."WindowEndsAtUtc" <= {now}
                   THEN EXCLUDED."WindowEndsAtUtc" ELSE current_code."WindowEndsAtUtc" END,
              "Sends" = CASE WHEN current_code."WindowEndsAtUtc" <= {now}
                   THEN 1 ELSE current_code."Sends" + 1 END
            WHERE current_code."ResendAfterUtc" <= {now}
              AND (current_code."WindowEndsAtUtc" <= {now} OR current_code."Sends" < {MaxSendsPerHour})
            """, cancellationToken);
        return written == 1;
    }

    public async Task<EmailLoginProof?> FindActiveAsync(string email, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        string key = EmailHash(email);
        var row = await Active(key).Select(item => new { item.ChallengeId, item.ProtectedProof })
            .SingleOrDefaultAsync(cancellationToken);
        if (row is null) {
            return null;
        }
        try {
            string json = Protector(key, row.ChallengeId).Unprotect(row.ProtectedProof);
            return JsonSerializer.Deserialize<EmailLoginProof>(json);
        } catch (CryptographicException) {
            return null;
        }
    }

    public async Task RecordFailureAsync(EmailLoginProof proof, CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        await Current(proof).ExecuteUpdateAsync(update => update
            .SetProperty(row => row.ProtectedProof, row => row.AttemptsLeft == 1 ? string.Empty : row.ProtectedProof)
            .SetProperty(row => row.AttemptsLeft, row => row.AttemptsLeft - 1), cancellationToken);
    }

    public async Task<bool> TryConsumeAsync(EmailLoginProof proof, CancellationToken cancellationToken) {
        await JoinTransactionAsync(cancellationToken);
        return await Current(proof).ExecuteUpdateAsync(update => update
            .SetProperty(row => row.ProtectedProof, string.Empty)
            .SetProperty(row => row.AttemptsLeft, 0), cancellationToken) == 1;
    }

    private IQueryable<EmailLoginChallenge> Current(EmailLoginProof proof) =>
        Active(EmailHash(proof.Target.Email)).Where(row => row.ChallengeId == proof.ChallengeId);

    private IQueryable<EmailLoginChallenge> Active(string key) {
        DateTime now = clock.GetUtcNow().UtcDateTime;
        return context.EmailLoginChallenges.AsNoTracking()
            .Where(row => row.EmailHash == key && row.AttemptsLeft > 0 && row.ExpiresAtUtc > now);
    }

    private async Task JoinTransactionAsync(CancellationToken cancellationToken) {
        await synchronizeTransactionAsync(cancellationToken);
        if (context.Database.CurrentTransaction is null) {
            throw new InvalidOperationException("An email sign-in code requires the caller's active transaction.");
        }
    }

    private IDataProtector Protector(string key, Guid challengeId) =>
        _protector.CreateProtector(key, challengeId.ToString("N"));

    internal static string EmailHash(string email) =>
        SecurityTokenGenerator.NormalizeForSecureHashing(email.Trim().ToLowerInvariant());
}
