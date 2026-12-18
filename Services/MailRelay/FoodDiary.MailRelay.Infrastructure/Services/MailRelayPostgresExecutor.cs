using System.Data;
using System.Diagnostics.CodeAnalysis;
using Npgsql;

namespace FoodDiary.MailRelay.Infrastructure.Services;

[ExcludeFromCodeCoverage]
internal sealed class MailRelayPostgresExecutor(NpgsqlDataSource dataSource) {
    // Each statement in a batch otherwise takes a fresh READ COMMITTED snapshot.
    // Restrict this isolation level to composite reads. Enqueue conflict recovery needs a fresh SELECT.
    public async Task<T> QueryPageAsync<T>(
        string sql,
        Action<NpgsqlCommand>? configure,
        Func<NpgsqlDataReader, CancellationToken, Task<T>> readAsync,
        CancellationToken cancellationToken) {
        await using NpgsqlConnection connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlTransaction transaction = await connection.BeginTransactionAsync(IsolationLevel.RepeatableRead, cancellationToken);
        await using (var readOnly = new NpgsqlCommand("set transaction read only", connection, transaction)) {
            await readOnly.ExecuteNonQueryAsync(cancellationToken);
        }
        T page = await QueryInTransactionAsync(connection, transaction, sql, configure, readAsync, cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return page;
    }

    public async Task<T> QueryAsync<T>(
        string sql,
        Action<NpgsqlCommand>? configure,
        Func<NpgsqlDataReader, CancellationToken, Task<T>> readAsync,
        CancellationToken cancellationToken) {
        NpgsqlConnection connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using (connection) {
            var command = new NpgsqlCommand(sql, connection);
            await using (command) {
                configure?.Invoke(command);

                NpgsqlDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
                await using (reader) {
                    return await readAsync(reader, cancellationToken);
                }
            }
        }
    }

    public async Task<int> ExecuteAsync(
        string sql,
        Action<NpgsqlCommand>? configure,
        CancellationToken cancellationToken) {
        NpgsqlConnection connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using (connection) {
            var command = new NpgsqlCommand(sql, connection);
            await using (command) {
                configure?.Invoke(command);
                return await command.ExecuteNonQueryAsync(cancellationToken);
            }
        }
    }

    public async Task<T> ScalarAsync<T>(
        string sql,
        Action<NpgsqlCommand>? configure,
        Func<object, T> map,
        string missingValueError,
        CancellationToken cancellationToken) {
        NpgsqlConnection connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using (connection) {
            var command = new NpgsqlCommand(sql, connection);
            await using (command) {
                configure?.Invoke(command);

                object value = await command.ExecuteScalarAsync(cancellationToken)
                               ?? throw new InvalidOperationException(missingValueError);
                return map(value);
            }
        }
    }

    public async Task<T> InTransactionAsync<T>(
        Func<NpgsqlConnection, NpgsqlTransaction, CancellationToken, Task<T>> action,
        CancellationToken cancellationToken) {
        NpgsqlConnection connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using (connection) {
            NpgsqlTransaction transaction = await connection.BeginTransactionAsync(cancellationToken);
            await using (transaction) {
                T result = await action(connection, transaction, cancellationToken);
                await transaction.CommitAsync(cancellationToken);
                return result;
            }
        }
    }

    public async Task<T> QueryInTransactionAsync<T>(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        string sql,
        Action<NpgsqlCommand>? configure,
        Func<NpgsqlDataReader, CancellationToken, Task<T>> readAsync,
        CancellationToken cancellationToken) {
        var command = new NpgsqlCommand(sql, connection, transaction);
        await using (command) {
            configure?.Invoke(command);

            NpgsqlDataReader reader = await command.ExecuteReaderAsync(cancellationToken);
            await using (reader) {
                return await readAsync(reader, cancellationToken);
            }
        }
    }
}
