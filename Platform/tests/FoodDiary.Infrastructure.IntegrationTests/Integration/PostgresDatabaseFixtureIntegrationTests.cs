using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class PostgresDatabaseFixtureIntegrationTests(PostgresDatabaseCollection.ContainerFixture postgres, PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task ApplicationPool_ResetsSessionsAndKeepsConcurrentWritersIndependent() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        string connectionString = db.Database.GetConnectionString()!;
        var options = new NpgsqlConnectionStringBuilder(connectionString);
        Assert.True(options.Pooling);
        Assert.False(options.NoResetOnClose);
        await using var first = new NpgsqlConnection(connectionString);
        await using var second = new NpgsqlConnection(connectionString);
        await first.OpenAsync();
        await second.OpenAsync();
        int originalSession = first.ProcessID;
        Assert.NotEqual(originalSession, second.ProcessID);
        await using (var change = new NpgsqlCommand("SET application_name = 'fixture-private'", first)) {
            await change.ExecuteNonQueryAsync();
        }
        await first.CloseAsync();
        await first.OpenAsync();
        Assert.Equal(originalSession, first.ProcessID);
        await using var read = new NpgsqlCommand("SHOW application_name", first);
        Assert.NotEqual("fixture-private", Assert.IsType<string>(await read.ExecuteScalarAsync()), StringComparer.Ordinal);
    }

    [RequiresDockerFact]
    public async Task DisposeAsync_DropsOnlyDatabasesCreatedByTheDisposedFixture() {
        string retained = await databaseFixture.CreateIsolatedDatabaseAsync();
        Assert.False(new NpgsqlConnectionStringBuilder(retained).Pooling);
        var fixture = new PostgresDatabaseFixture(postgres);
        string dropped;
        try {
            await using FoodDiaryDbContext prepared = await fixture.CreateDbContextAsync();
            dropped = prepared.Database.GetConnectionString()!;
            await prepared.Database.OpenConnectionAsync();
        } finally {
            await fixture.DisposeAsync();
        }

        await using var missing = new NpgsqlConnection(dropped);
        PostgresException error = await Assert.ThrowsAsync<PostgresException>(() => missing.OpenAsync());
        Assert.Equal(PostgresErrorCodes.InvalidCatalogName, error.SqlState);

        await using var retainedConnection = new NpgsqlConnection(retained);
        await retainedConnection.OpenAsync();
    }
}
