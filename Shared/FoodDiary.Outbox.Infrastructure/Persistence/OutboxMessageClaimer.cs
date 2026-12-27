using FoodDiary.Persistence.PostgreSql;
using FoodDiary.Outbox.Abstractions;
using FoodDiary.Persistence.Abstractions;
using System.Globalization;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;

namespace FoodDiary.Outbox.Infrastructure.Persistence;

internal static class OutboxMessageClaimer {
    public static async Task<OutboxClaimBatch<TMessage>> ClaimDueAsync<TMessage>(
        DbContext context,
        DbSet<TMessage> messages,
        string tableName,
        int batchSize,
        DateTime nowUtc,
        TimeSpan leaseDuration,
        IQueryable<TMessage>? claimedQuery = null,
        CancellationToken cancellationToken = default,
        IReadOnlyCollection<Guid>? allowedMessageIds = null)
        where TMessage : class, IOutboxMessage {
        ArgumentOutOfRangeException.ThrowIfLessThanOrEqual(leaseDuration, TimeSpan.Zero);

        string workerId = TruncateWorkerId(string.Create(
            CultureInfo.InvariantCulture,
            $"{Environment.MachineName}:{Environment.ProcessId}:{Guid.NewGuid():N}"));
        DateTime lockedUntilUtc = nowUtc.Add(leaseDuration);

        EnsureCleanEntry(context);
        // A claim must materialize the current lease, not a previously tracked snapshot.
        context.ChangeTracker.Clear();

        if (!context.Database.IsRelational()) {
            OutboxClaimBatch<TMessage> claim = await ClaimDueWithTrackedEntitiesAsync(
                allowedMessageIds is null ? claimedQuery ?? messages : (claimedQuery ?? messages).Where(message => allowedMessageIds.Contains(EF.Property<Guid>(message, "Id"))),
                batchSize,
                nowUtc,
                lockedUntilUtc,
                workerId,
                cancellationToken).ConfigureAwait(false);
            await context.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
            return claim;
        }

        return await ClaimDueWithRelationalDatabaseAsync(
            context,
            messages,
            ValidateTableName(tableName),
            batchSize,
            nowUtc,
            lockedUntilUtc,
            workerId,
            claimedQuery,
            cancellationToken, allowedMessageIds).ConfigureAwait(false);
    }

    private static void EnsureCleanEntry(DbContext context) {
        if (context is IModuleScopeGuard scopeGuard) {
            scopeGuard.EnsureCleanEntry();
            return;
        }
        if (context.ChangeTracker.HasChanges()) {
            throw new InvalidOperationException("A top-level transaction cannot save pending changes from its caller. Enter the transaction before mutating tracked entities.");
        }
        if (context.Database.IsRelational() && context.Database.CurrentTransaction is not null) {
            throw new InvalidOperationException("A top-level transaction cannot be nested in an existing transaction.");
        }
    }

    private static async Task<OutboxClaimBatch<TMessage>> ClaimDueWithRelationalDatabaseAsync<TMessage>(
        DbContext context,
        DbSet<TMessage> messages,
        string tableName,
        int batchSize,
        DateTime nowUtc,
        DateTime lockedUntilUtc,
        string workerId,
        IQueryable<TMessage>? claimedQuery,
        CancellationToken cancellationToken,
        IReadOnlyCollection<Guid>? allowedMessageIds)
        where TMessage : class, IOutboxMessage {
        IExecutionStrategy strategy = context.Database.CreateExecutionStrategy();
        (int? reclaimedCount, OutboxPendingSnapshot? pending) = await strategy.ExecuteAsync(() => ExecuteClaimTransactionAsync(
            context,
            tableName,
            batchSize,
            nowUtc,
            lockedUntilUtc,
            workerId,
            cancellationToken, allowedMessageIds)).ConfigureAwait(false);

        if (reclaimedCount is null) {
            return new OutboxClaimBatch<TMessage>([], ReclaimedCount: 0, pending);
        }

        IQueryable<TMessage> query = claimedQuery ?? messages;
        List<TMessage> claimed = await query
            .Where(message => EF.Property<string?>(message, "LockedBy") == workerId)
            .OrderBy(message => EF.Property<DateTime>(message, "CreatedOnUtc"))
            .ToListAsync(cancellationToken)
            .ConfigureAwait(false);
        return new OutboxClaimBatch<TMessage>(claimed, reclaimedCount.Value);
    }

    private sealed record ClaimCandidate(Guid? Id, bool Reclaimed, DateTime? OldestCreatedOnUtc);

    private static async Task<(int? ReclaimedCount, OutboxPendingSnapshot? Pending)> ExecuteClaimTransactionAsync(
        DbContext context,
        string tableName,
        int batchSize,
        DateTime nowUtc,
        DateTime lockedUntilUtc,
        string workerId,
        CancellationToken cancellationToken,
        IReadOnlyCollection<Guid>? allowedMessageIds) {
        IDbContextTransaction transaction = await context.Database
            .BeginTransactionAsync(cancellationToken)
            .ConfigureAwait(false);
        await using (transaction.ConfigureAwait(false)) {
#pragma warning disable EF1002
            // Only an empty unscoped poll ends the batch. Return its pending-age sample with the same
            // statement, including delayed and locked messages, without aggregating history per claim.
            List<ClaimCandidate> candidates = await context.Database
                .SqlQueryRaw<ClaimCandidate>(
                    $"""
                    WITH due AS MATERIALIZED (
                        SELECT "Id", "LockedUntilUtc" IS NOT NULL AS "Reclaimed"
                        FROM {tableName}
                        WHERE "ProcessedOnUtc" IS NULL
                          AND "DeadLetteredOnUtc" IS NULL
                          AND "NextAttemptOnUtc" <= @nowUtc
                          AND ("LockedUntilUtc" IS NULL OR "LockedUntilUtc" <= @nowUtc)
                          AND (@scopeAll OR "Id" = ANY(@allowedIds))
                        ORDER BY "CreatedOnUtc", "Id"
                        LIMIT @batchSize
                        FOR UPDATE SKIP LOCKED
                    )
                    SELECT "Id", "Reclaimed", NULL::timestamptz AS "OldestCreatedOnUtc" FROM due
                    UNION ALL
                    SELECT NULL::uuid, false, (
                        SELECT MIN("CreatedOnUtc") FROM {tableName}
                        WHERE "ProcessedOnUtc" IS NULL AND "DeadLetteredOnUtc" IS NULL
                    )
                    WHERE @scopeAll AND NOT EXISTS (SELECT 1 FROM due)
                    """,
                    new NpgsqlParameter<DateTime>("nowUtc", nowUtc),
                    new NpgsqlParameter<int>("batchSize", batchSize),
                    new NpgsqlParameter<bool>("scopeAll", allowedMessageIds is null),
                    new NpgsqlParameter<Guid[]>("allowedIds", allowedMessageIds is null ? [] : [.. allowedMessageIds]))
                .ToListAsync(cancellationToken)
                .ConfigureAwait(false);
#pragma warning restore EF1002

            if (candidates.Count == 0 || candidates[0].Id is null) {
                await transaction.RollbackAsync(cancellationToken).ConfigureAwait(false);
                return (null, candidates.Count == 0 ? null : new OutboxPendingSnapshot(candidates[0].OldestCreatedOnUtc));
            }

            Guid[] ids = [.. candidates.Select(static candidate => candidate.Id!.Value)];
            int reclaimedCount = candidates.Count(static candidate => candidate.Reclaimed);

#pragma warning disable EF1002
            await context.Database
                .ExecuteSqlRawAsync(
                    $"""
                    UPDATE {tableName}
                    SET "LockedUntilUtc" = @lockedUntilUtc, "LockedBy" = @workerId
                    WHERE "Id" = ANY(@ids)
                    """,
                    [
                        new NpgsqlParameter<DateTime>("lockedUntilUtc", lockedUntilUtc),
                        new NpgsqlParameter<string>("workerId", workerId),
                        new NpgsqlParameter<Guid[]>("ids", ids),
                    ],
                    cancellationToken)
                .ConfigureAwait(false);
#pragma warning restore EF1002

            await VerifiedTransactionCommit.CommitAsync(transaction, cancellationToken).ConfigureAwait(false);
            return (reclaimedCount, null);
        }
    }

    private static string ValidateTableName(string tableName) =>
        tableName switch {
            "\"EmailOutbox\"" => tableName,
            "\"ImageObjectDeletionOutbox\"" => tableName,
            "\"NotificationWebPushOutbox\"" => tableName,
            "\"AchievementEvaluationOutbox\"" => tableName,
            _ => throw new ArgumentOutOfRangeException(nameof(tableName), tableName, "Unsupported outbox table."),
        };

    private static string TruncateWorkerId(string workerId) =>
        workerId.Length <= 128 ? workerId : workerId[..128];

    private static async Task<OutboxClaimBatch<TMessage>> ClaimDueWithTrackedEntitiesAsync<TMessage>(
        IQueryable<TMessage> messages,
        int batchSize,
        DateTime nowUtc,
        DateTime lockedUntilUtc,
        string workerId,
        CancellationToken cancellationToken)
        where TMessage : class, IOutboxMessage {
        List<TMessage> claimed = await messages
            .Where(message =>
                EF.Property<DateTime?>(message, "ProcessedOnUtc") == null &&
                EF.Property<DateTime?>(message, "DeadLetteredOnUtc") == null &&
                EF.Property<DateTime>(message, "NextAttemptOnUtc") <= nowUtc &&
                (EF.Property<DateTime?>(message, "LockedUntilUtc") == null ||
                 EF.Property<DateTime?>(message, "LockedUntilUtc") <= nowUtc))
            .OrderBy(message => EF.Property<DateTime>(message, "CreatedOnUtc"))
            .Take(batchSize)
            .ToListAsync(cancellationToken)
            .ConfigureAwait(false);

        int reclaimedCount = 0;
        foreach (TMessage message in claimed) {
            if (message.LockedUntilUtc is not null) {
                reclaimedCount++;
            }

            message.MarkClaimed(lockedUntilUtc, workerId);
        }

        return new OutboxClaimBatch<TMessage>(claimed, reclaimedCount);
    }
}
