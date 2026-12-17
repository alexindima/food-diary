using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

public sealed partial class UserCleanupService(
    UsersDbContext dbContext,
    IEnumerable<IUserDataPurgeParticipant> participants,
    ILogger<UserCleanupService> logger,
    IModuleTransactionCoordinator transactionCoordinator,
    IModuleScopeGuard scopeGuard,
    IEnumerable<IUserContentRetentionParticipant>? contentRetentionParticipants = null,
    IEnumerable<IUserPurgeGuard>? purgeGuards = null) : IUserCleanupService {
    private readonly IReadOnlyList<IUserDataPurgeParticipant> _participants = ValidateParticipants(participants);
    private readonly IReadOnlyList<IUserContentRetentionParticipant> _contentRetentionParticipants =
        ValidateContentRetentionParticipants(contentRetentionParticipants ?? []);

    public async Task<int> CleanupOwnedFixtureUsersAsync(Guid runId, IReadOnlyList<Guid> userIds, DateTime olderThanUtc, CancellationToken cancellationToken) {
        if (runId == Guid.Empty || userIds.Count is < 1 or > 20 || userIds.Any(id => id == Guid.Empty) || userIds.Distinct().Count() != userIds.Count) {
            throw new ArgumentException("An explicit bounded fixture identity set is required.", nameof(userIds));
        }
        cancellationToken.ThrowIfCancellationRequested();
        scopeGuard.EnsureCleanEntry();
        UserId[] ids = [.. userIds.Select(id => new UserId(id))];
        var candidates = await dbContext.Users.AsNoTracking().Where(user => Enumerable.Contains(ids, user.Id)).OrderBy(user => user.Id)
            .Select(user => new { user.Id, user.Email, user.DeletedAt, user.IsActive })
            .ToListAsync(cancellationToken);
        string[] allowedEmails = [$"webmcp-fixture-{runId:D}-client@example.test", $"webmcp-fixture-{runId:D}-dietologist@example.test"];
        DateTime threshold = NormalizeUtc(olderThanUtc);
        // Validate the entire set before the first independently committed deletion.
        if (candidates.Any(user => user.Email is null || !allowedEmails.Contains(user.Email, StringComparer.Ordinal) || user.IsActive || user.DeletedAt is null || user.DeletedAt > threshold)) {
            throw new InvalidOperationException("Fixture purge refuses foreign or active accounts.");
        }
        int removed = 0;
        var remaining = candidates.ToList();
        for (int pass = 0; pass < candidates.Count && remaining.Count > 0; pass++) {
            bool progress = false;
            foreach (var candidate in remaining.ToArray()) {
                if (await CleanupUserAsync(candidate.Id, reassignTarget: null, threshold, cancellationToken)) {
                    remaining.Remove(candidate);
                    removed++;
                    progress = true;
                }
            }
            if (!progress) {
                break;
            }
        }
        return removed;
    }

    private static IReadOnlyList<IUserDataPurgeParticipant> ValidateParticipants(IEnumerable<IUserDataPurgeParticipant> participants) {
        IUserDataPurgeParticipant[] ordered = [.. participants.OrderBy(participant => participant.Order)];
        if (ordered.Length == 0 || ordered.Select(participant => participant.Order).Distinct().Count() != ordered.Length) {
            throw new InvalidOperationException("User purge requires explicitly composed participants with unique ordering.");
        }
        return ordered;
    }

    public async Task<UserCleanupBatch> CleanupDeletedUsersAsync(
        DateTime olderThanUtc,
        int batchSize,
        Guid? reassignUserId,
        UserCleanupCursor? after = null,
        CancellationToken cancellationToken = default) {
        if (batchSize <= 0) {
            throw new ArgumentOutOfRangeException(nameof(batchSize), "Batch size must be greater than zero.");
        }

        cancellationToken.ThrowIfCancellationRequested();
        scopeGuard.EnsureCleanEntry();
        if (dbContext.Database.IsRelational()) {
            await dbContext.Database.UseTransactionAsync(transactionCoordinator.CurrentTransaction, cancellationToken);
        }
        UserId? reassignTarget = await ResolveReassignTargetAsync(reassignUserId, cancellationToken);
        DateTime thresholdUtc = NormalizeUtc(olderThanUtc);
        IReadOnlyList<UserCleanupCursor> candidates = await GetDeletedUserIdsAsync(thresholdUtc, batchSize, after, cancellationToken);
        int removed = 0;
        int failed = 0;

        foreach (UserCleanupCursor candidate in candidates) {
            cancellationToken.ThrowIfCancellationRequested();
            UserId userId = candidate.UserId;
            try {
                UserId? retainedContentOwner = reassignTarget ?? await ResolveRetainedContentOwnerAsync(userId, cancellationToken);
                if (await CleanupUserAsync(userId, reassignTarget, thresholdUtc, cancellationToken, retainedContentOwner)) {
                    removed++;
                }
            } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
                throw;
            } catch (Exception ex) {
                failed++;
                logger.LogError(ex, "Failed to clean up deleted user {UserId}. Continuing with the next deleted user.", userId.Value);
            }
        }
        cancellationToken.ThrowIfCancellationRequested();
        return new UserCleanupBatch(removed, candidates.Count - removed - failed, failed, candidates.Count == 0 ? null : candidates[^1]);
    }

    private async Task<UserId?> ResolveReassignTargetAsync(Guid? reassignUserId, CancellationToken cancellationToken) {
        if (!reassignUserId.HasValue) {
            return null;
        }

        var targetId = new UserId(reassignUserId.Value);
        bool candidate = await dbContext.Users
            .AsNoTracking()
            .AnyAsync(
                u => u.Id == targetId && u.DeletedAt == null && u.IsActive,
                cancellationToken);
        if (candidate) {
            return targetId;
        }

        logger.LogWarning(
            "User cleanup reassign target {UserId} was not found or is not active. Proceeding without full catalog reassignment.",
            reassignUserId);
        return null;
    }

    private static DateTime NormalizeUtc(DateTime value) {
        return value.Kind switch {
            DateTimeKind.Utc => value,
            DateTimeKind.Local => value.ToUniversalTime(),
            _ => DateTime.SpecifyKind(value, DateTimeKind.Utc),
        };
    }

    private async Task<IReadOnlyList<UserCleanupCursor>> GetDeletedUserIdsAsync(
        DateTime thresholdUtc, int batchSize, UserCleanupCursor? after, CancellationToken cancellationToken) {
        IQueryable<User> candidates = dbContext.Users.AsNoTracking()
            .Where(user => user.DeletedAt != null && user.DeletedAt <= thresholdUtc);
        if (after is not null) {
            candidates = candidates.Where(user => EF.Functions.GreaterThan(
                ValueTuple.Create(user.DeletedAt!.Value, user.Id), ValueTuple.Create(after.DeletedAtUtc, after.UserId)));
        }
        return await candidates
            .OrderBy(user => user.DeletedAt)
            .ThenBy(user => user.Id)
            .Select(user => new UserCleanupCursor(user.DeletedAt!.Value, user.Id))
            .Take(batchSize)
            .ToListAsync(cancellationToken);
    }

    internal Task<bool> CleanupUserAsync(
        UserId userId,
        UserId? reassignTarget,
        DateTime thresholdUtc,
        CancellationToken cancellationToken,
        UserId? retainedContentOwner = null) {
        return transactionCoordinator.ExecuteItemAsync(async (transaction, token) => {
            await dbContext.Database.UseTransactionAsync(transaction, token);
            // Take owner locks before the user row, in the same order as the owner's commands.
            foreach (IUserPurgeGuard guard in purgeGuards ?? []) {
                if (!await guard.CanPurgeAsync(userId, token)) {
                    return false;
                }
            }
            FormattableString eligibilitySql = $"""
                SELECT 1 AS "Value"
                FROM "Users"
                WHERE "Id" = {userId.Value}
                  AND "DeletedAt" IS NOT NULL
                  AND "DeletedAt" <= {thresholdUtc}
                  AND "IsActive" = FALSE
                FOR UPDATE
                """;
            int? eligible = await dbContext.Database
                .SqlQuery<int>(eligibilitySql)
                .SingleOrDefaultAsync(token);
            if (eligible != 1) {
                return false;
            }

            foreach (IUserContentRetentionParticipant participant in _contentRetentionParticipants) {
                await participant.LockOwnedContentAsync(userId, token);
            }
            if ((retainedContentOwner ?? reassignTarget) is { } contentOwner) {
                foreach (IUserContentRetentionParticipant participant in _contentRetentionParticipants) {
                    await participant.RetainReferencedContentAsync(userId, contentOwner, token);
                }
            } else {
                foreach (IUserContentRetentionParticipant participant in _contentRetentionParticipants) {
                    if (await participant.HasReferencedContentAsync(userId, token)) {
                        // Scheduled cleanup retries in the next full pass; strict fixture cleanup refuses transfer.
                        return false;
                    }
                }
            }

            await dbContext.Users.Where(user => user.Id == userId)
                .ExecuteUpdateAsync(setters => setters.SetProperty(user => user.ProfileImageAssetId, (ImageAssetId?)null), token);

            foreach (IUserDataPurgeParticipant participant in _participants) {
                await participant.PurgeAsync(userId, reassignTarget: null, token);
            }
            await DeleteUserRowsAsync(userId, token);
            return true;
        }, cancellationToken);
    }

    private async Task DeleteUserRowsAsync(UserId userId, CancellationToken cancellationToken) {
        await dbContext.UserRoles.Where(role => role.UserId == userId).ExecuteDeleteAsync(cancellationToken);
        await dbContext.Users.Where(u => u.Id == userId).ExecuteDeleteAsync(cancellationToken);
    }
}
