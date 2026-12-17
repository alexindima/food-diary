using NpgsqlTypes;
using System.Data;
using System.Data.Common;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodDiary.Modules.Images.Infrastructure.Persistence;

public sealed class EfImageConfirmationTransactionRunner(
    IModuleTransactionCoordinator coordinator, ImagesDbContext context, IModuleScopeGuard scopeGuard) : IImageConfirmationTransactionRunner {
    private int? _leaseSession;

    public async Task<T> WithStorageLeaseAsync<T>(ImageAssetId assetId, UserId ownerId, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) {
        ArgumentNullException.ThrowIfNull(operation);
        scopeGuard.EnsureCleanEntry();
        if (_leaseSession.HasValue) {
            throw new InvalidOperationException("Image storage leases cannot be nested.");
        }

        // Pin the scoped connection directly. EF counts opens independently per participant
        // when attaching a transaction, so closing one facade need not return the pool slot.
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(60));
        var connection = (NpgsqlConnection)context.Database.GetDbConnection();
        bool openedHere = connection.State != ConnectionState.Open;
        if (openedHere) {
            await connection.OpenAsync(deadline.Token);
        }
        try {
            _leaseSession = connection.ProcessID;
            try {
                await SetLeaseAsync(connection, assetId, ownerId, acquire: true, deadline.Token);
                return await operation(deadline.Token);
            } finally {
                if (connection.State == ConnectionState.Open && connection.ProcessID == _leaseSession) {
                    await SetLeaseAsync(connection, assetId, ownerId, acquire: false, CancellationToken.None);
                }
            }
        } finally {
            _leaseSession = null;
            if (openedHere) {
                await connection.CloseAsync();
            }
        }
    }

    private static async Task SetLeaseAsync(NpgsqlConnection connection, ImageAssetId assetId, UserId ownerId,
        bool acquire, CancellationToken cancellationToken) {
        // Take the owner lock first, shared across independent uploads. Owner transfer and
        // purge take it exclusively. Always release both, including after a cancelled wait.
        const string acquireSql = """
            SELECT pg_advisory_lock_shared(hashtextextended(@owner, 0));
            SELECT pg_advisory_lock(hashtextextended(@asset, 0));
            """;
        const string releaseSql = """
            SELECT pg_advisory_unlock(hashtextextended(@asset, 0));
            SELECT pg_advisory_unlock_shared(hashtextextended(@owner, 0));
            """;
        var command = new NpgsqlCommand(acquire ? acquireSql : releaseSql, connection) { CommandTimeout = acquire ? 60 : 5 };
        await using (command) {
            command.Parameters.AddWithValue("owner", NpgsqlDbType.Text, ImagesDbContext.OwnerLockKey(ownerId));
            command.Parameters.AddWithValue("asset", NpgsqlDbType.Text, ImagesDbContext.AssetLockKey(assetId));
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
    }

    public async Task<T> ExecuteSerializedAsync<T>(
        ImageAssetId assetId,
        Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) {
        ArgumentNullException.ThrowIfNull(operation);
        return await coordinator.ExecuteAsync(async (transaction, token) => {
            if (_leaseSession.HasValue && ((NpgsqlConnection)transaction.Connection!).ProcessID != _leaseSession) {
                throw new InvalidOperationException("Image storage lease was lost before finalization.");
            }
            await AcquireLockAsync(assetId, transaction, token);
            return await operation(token);
        }, cancellationToken);
    }

    private static async Task AcquireLockAsync(
        ImageAssetId assetId,
        DbTransaction transaction,
        CancellationToken cancellationToken) {
        var postgresTransaction = (NpgsqlTransaction)transaction;
        var command = new NpgsqlCommand(
            "SELECT pg_advisory_xact_lock(hashtextextended(@serialization_key, 0))",
            postgresTransaction.Connection,
            postgresTransaction);
        await using (command) {
            command.Parameters.AddWithValue(
                "serialization_key",
                NpgsqlDbType.Text,
                ImagesDbContext.AssetLockKey(assetId));
            await command.ExecuteNonQueryAsync(cancellationToken);

            // Re-read the authorized row under a lock for the short database-only transition.
            command.CommandText = """SELECT "Id" FROM "ImageAssets" WHERE "Id" = @asset_id FOR UPDATE""";
            command.Parameters.Clear();
            command.Parameters.AddWithValue("asset_id", NpgsqlDbType.Uuid, assetId.Value);
            await command.ExecuteNonQueryAsync(cancellationToken);
        }
    }
}
