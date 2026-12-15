using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Persistence.Abstractions;
using System.Buffers.Binary;
using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Persistence.Runtime.Persistence.Shared;

internal sealed class EfAtomicCommandExecutor(IModuleTransactionCoordinator coordinator, SharedPersistenceDbContext context,
    TimeProvider timeProvider) : IAtomicCommandExecutor {
    private static readonly JsonSerializerOptions ReceiptJsonOptions = new(JsonSerializerDefaults.Web) {
        Converters = { new AtomicResultJsonConverter() },
    };

    public Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) =>
        coordinator.ExecuteAsync((_, token) => operation(token), cancellationToken);

    public Task<T> ExecuteAsync<T>(AtomicOperation identity, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) =>
        ExecuteWithReceiptAsync(identity, operation, serializable: false, cancellationToken);

    public Task<T> ExecuteSerializableAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) =>
        coordinator.ExecuteSerializableAsync(operation, cancellationToken);

    public Task<T> ExecuteSerializableAsync<T>(AtomicOperation identity, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) =>
        ExecuteWithReceiptAsync(identity, operation, serializable: true, cancellationToken);

    private async Task<T> ExecuteWithReceiptAsync<T>(AtomicOperation identity, Func<CancellationToken, Task<T>> operation,
        bool serializable, CancellationToken cancellationToken) {
        ArgumentNullException.ThrowIfNull(identity);
        if (identity.UserId == Guid.Empty || identity.Key.Length != 64 || identity.RequestHash.Length != 64 || identity.Retention <= TimeSpan.Zero
            || identity.Retention > TimeSpan.FromDays(7)) {
            throw new ArgumentException("An atomic operation requires key/request digests and bounded retention.", nameof(identity));
        }
        if (identity.ReplayOnly) {
            // A plain SELECT cannot see a concurrent uncommitted insert. Never wait for the key or run the handler.
            SharedTransactionBoundary.EnsureCleanEntry(context);
            AtomicCommandReceipt? committed = await ReadReceiptAsync(cancellationToken);
            return committed is not null && committed.ExpiresOnUtc > timeProvider.GetUtcNow().UtcDateTime
                ? Replay(committed)
                : Conflict("Idempotency.InProgress", "The idempotency key is already being processed.");
        }
        long lockKey = BinaryPrimitives.ReadInt64BigEndian(SHA256.HashData(Encoding.UTF8.GetBytes(identity.Key)));
        if (serializable) {
            return await ExecuteSerializedReceiptAsync(lockKey, ExecuteLockedAsync, cancellationToken);
        }
        return await coordinator.ExecuteAsync(async (_, token) => {
            await context.Database.ExecuteSqlAsync($"select pg_advisory_xact_lock({lockKey})", token);
            return await ExecuteLockedAsync(token);
        }, cancellationToken);

        Task<AtomicCommandReceipt?> ReadReceiptAsync(CancellationToken token) =>
            context.Set<AtomicCommandReceipt>().AsNoTracking().SingleOrDefaultAsync(receipt => receipt.Key == identity.Key, token);

        static T Conflict(string code, string message) {
            string failure = JsonSerializer.Serialize(Result.Failure(new Error(code, message, ErrorKind.Conflict)), ReceiptJsonOptions);
            return JsonSerializer.Deserialize<T>(failure, ReceiptJsonOptions)!;
        }

        T Replay(AtomicCommandReceipt receipt) =>
            receipt.UserId == identity.UserId && string.Equals(receipt.RequestHash, identity.RequestHash, StringComparison.Ordinal)
                && string.Equals(receipt.ResponseType, typeof(T).FullName, StringComparison.Ordinal)
                ? JsonSerializer.Deserialize<T>(receipt.ResponseJson, ReceiptJsonOptions)!
                : Conflict("Idempotency.Conflict", "The idempotency key was already used with a different request.");

        async Task<T> ExecuteLockedAsync(CancellationToken token) {
            DateTime now = timeProvider.GetUtcNow().UtcDateTime;
            AtomicCommandReceipt? receipt = await ReadReceiptAsync(token);
            if (receipt is not null && receipt.ExpiresOnUtc > now) {
                return Replay(receipt);
            }
            if (receipt is not null) {
                await context.Set<AtomicCommandReceipt>().Where(receipt => receipt.Key == identity.Key)
                    .ExecuteDeleteAsync(token);
            }
            T result = await operation(token);
            if (result is not Result { IsFailure: true }) {
                context.Add(new AtomicCommandReceipt {
                    UserId = identity.UserId,
                    Key = identity.Key,
                    RequestHash = identity.RequestHash,
                    ResponseType = typeof(T).FullName!,
                    ResponseJson = JsonSerializer.Serialize(result, ReceiptJsonOptions),
                    ExpiresOnUtc = now.Add(identity.Retention),
                });
            }
            return result;
        }
    }

    private Task<T> ExecuteSerializedReceiptAsync<T>(long key, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken) {
        SharedTransactionBoundary.EnsureCleanEntry(context);
        // A waiter must acquire the key before its SERIALIZABLE snapshot. Wrap the coordinator
        // in the provider strategy so every retry repeats the lock acquisition on its own session.
        return context.Database.CreateExecutionStrategy().ExecuteAsync(async token => {
            await context.Database.OpenConnectionAsync(token);
            bool transferred = false;
            try {
                await context.Database.ExecuteSqlAsync($"SELECT pg_advisory_lock({key})", token);
                return await coordinator.ExecuteSerializableAsync(async attempt => {
                    // The same PostgreSQL connection holds both locks during the handover.
                    // COMMIT or ROLLBACK will release the transaction lock even on cancellation.
                    await context.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock({key})", attempt);
                    await context.Database.ExecuteSqlAsync($"SELECT pg_advisory_unlock({key})", attempt);
                    transferred = true;
                    return await operation(attempt);
                }, token);
            } finally {
                try {
                    // BEGIN or lock handover can fail after PostgreSQL acquired the session lock.
                    if (!transferred && context.Database.GetDbConnection().State == ConnectionState.Open) {
                        await context.Database.ExecuteSqlAsync($"SELECT pg_advisory_unlock({key})", CancellationToken.None);
                    }
                } finally {
                    await context.Database.CloseConnectionAsync();
                }
            }
        }, cancellationToken);
    }
}
