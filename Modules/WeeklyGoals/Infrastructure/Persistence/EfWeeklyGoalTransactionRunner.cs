using NpgsqlTypes;
using System.Data.Common;
using FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using Npgsql;

namespace FoodDiary.Modules.WeeklyGoals.Infrastructure.Persistence;

public sealed class EfWeeklyGoalTransactionRunner(IModuleTransactionCoordinator coordinator) : IWeeklyGoalTransactionRunner {
    public async Task<T> ExecuteSerializedAsync<T>(
        UserId userId,
        DateTime weekStartUtc,
        Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) {
        ArgumentNullException.ThrowIfNull(operation);
        return await coordinator.ExecuteAsync(async (transaction, token) => {
            await AcquireLocksAsync([Key(userId, weekStartUtc)], transaction, token);
            return await operation(token);
        }, cancellationToken);
    }

    internal static string Key(UserId userId, DateTime weekStartUtc) => $"weekly-goal:{userId.Value:N}:{weekStartUtc:O}";

    internal static async Task AcquireLocksAsync(
        string[] keys,
        DbTransaction transaction,
        CancellationToken cancellationToken) {
        var postgresTransaction = (NpgsqlTransaction)transaction;
        // Lock in the same order across overlapping batches and individual edits, in one round trip.
        await using var command = new NpgsqlCommand(
            """
            SELECT pg_advisory_xact_lock(lock_id)
            FROM (SELECT DISTINCT hashtextextended(k, 0) AS lock_id FROM unnest(@keys) AS keys(k) ORDER BY lock_id) AS locks
            """,
            postgresTransaction.Connection,
            postgresTransaction);
        command.Parameters.AddWithValue("keys", NpgsqlDbType.Array | NpgsqlDbType.Text, keys);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
