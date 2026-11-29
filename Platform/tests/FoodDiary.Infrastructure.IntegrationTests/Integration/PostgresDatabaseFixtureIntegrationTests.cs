using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class PostgresDatabaseFixtureIntegrationTests(PostgresDatabaseCollection.ContainerFixture postgres, PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task DisposeAsync_DropsOnlyDatabasesCreatedByTheDisposedFixture() {
        string retained = await databaseFixture.CreateIsolatedDatabaseAsync();
        var fixture = new PostgresDatabaseFixture(postgres);
        string dropped;
        try {
            dropped = await fixture.CreateIsolatedDatabaseAsync();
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
