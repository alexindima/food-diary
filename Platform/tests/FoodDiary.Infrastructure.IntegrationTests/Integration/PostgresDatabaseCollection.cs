namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[CollectionDefinition("postgres-database")]
[ExcludeFromCodeCoverage]
public sealed class PostgresDatabaseCollection : ICollectionFixture<PostgresContainerFixture>, IClassFixture<PostgresDatabaseFixture> {
    public const string Name = "postgres-database";
}
