using System.Collections.Concurrent;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[ExcludeFromCodeCoverage]
public sealed class PostgresDatabaseFixture(PostgresDatabaseCollection.ContainerFixture postgres) : IAsyncLifetime {
    private readonly ConcurrentQueue<string> _databases = new();
    private readonly ConcurrentBag<string> _applicationPools = [];

    public Task InitializeAsync() => Task.CompletedTask;

    public async Task DisposeAsync() {
        if (_databases.IsEmpty) {
            return;
        }

        // The container is shared, but each class owns only the databases it created.
        while (_applicationPools.TryTake(out string? poolKey)) {
            await using var pool = new NpgsqlConnection(poolKey);
            NpgsqlConnection.ClearPool(pool);
        }
        await using var connection = new NpgsqlConnection(postgres.GetConnectionString());
        await connection.OpenAsync().ConfigureAwait(false);
        await using NpgsqlCommand command = connection.CreateCommand();
        while (_databases.TryPeek(out string? databaseName)) {
            command.CommandText = $"DROP DATABASE IF EXISTS \"{databaseName}\" WITH (FORCE)";
            await command.ExecuteNonQueryAsync().ConfigureAwait(false);
            _databases.TryDequeue(out _);
        }
    }

    public Task<FoodDiaryDbContext> CreateDbContextAsync() => CreateDbContextAsync([]);

    public async Task<FoodDiaryDbContext> CreateDbContextAsync(params IInterceptor[] migrationInterceptors) {
        string connectionString = await CreateIsolatedDatabaseAsync().ConfigureAwait(false);

        // Npgsql accesses migration history before EF's internal retry boundary.
        // Retry the entire schema bootstrap with a fresh context, never test operations.
        DbContextOptions<FoodDiaryDbContext> migrationOptions = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .AddInterceptors(migrationInterceptors)
            .UseNpgsql(connectionString, options => options.EnableRetryOnFailure(
                maxRetryCount: 2, maxRetryDelay: TimeSpan.FromSeconds(2), errorCodesToAdd: null))
            .Options;
        await using var migrationContext = new FoodDiaryDbContext(migrationOptions);
        await migrationContext.Database.CreateExecutionStrategy().ExecuteAsync(async () => {
            await using var attempt = new FoodDiaryDbContext(migrationOptions);
            await attempt.Database.MigrateAsync().ConfigureAwait(false);
        }).ConfigureAwait(false);
        // Repeatedly opening unpooled loopback sockets can exhaust local endpoints on Windows.
        // Reuse only within this database. Keep bootstrap and migration tests unpooled.
        var application = new NpgsqlConnectionStringBuilder(connectionString) {
            Pooling = true,
            ConnectionIdleLifetime = 5,
            ConnectionPruningInterval = 1,
        };
        _applicationPools.Add(application.ConnectionString);
        return CreateDbContext(application.ConnectionString);
    }

    public async Task<string> CreateIsolatedDatabaseAsync() {
        string containerConnectionString = postgres.GetConnectionString();
        string databaseName = $"fooddiary_test_{Guid.NewGuid():N}";
        await CreateDatabaseAsync(containerConnectionString, databaseName).ConfigureAwait(false);

        var connectionStringBuilder = new NpgsqlConnectionStringBuilder(containerConnectionString) {
            Database = databaseName,
            Pooling = false,
        };

        return connectionStringBuilder.ConnectionString;
    }

    public FoodDiaryDbContext CreateDbContext(string connectionString, bool enableRetries = false) {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(
                connectionString,
                npgsqlOptions => {
                    if (enableRetries) {
                        npgsqlOptions.EnableRetryOnFailure();
                    }
                })
            .Options;

        return new FoodDiaryDbContext(options);
    }

    private async Task CreateDatabaseAsync(string connectionString, string databaseName) {
        var connection = new NpgsqlConnection(connectionString);
        await using (connection.ConfigureAwait(false)) {
            await connection.OpenAsync().ConfigureAwait(false);

            NpgsqlCommand command = connection.CreateCommand();
            await using (command.ConfigureAwait(false)) {
                command.CommandText = $"CREATE DATABASE \"{databaseName}\"";
                _databases.Enqueue(databaseName);
                await command.ExecuteNonQueryAsync().ConfigureAwait(false);
            }
        }
    }
}
