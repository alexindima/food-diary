using System.Net;
using System.Security.Cryptography;
using Docker.DotNet.Models;
using Testcontainers.PostgreSql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[CollectionDefinition("postgres-database")]
[ExcludeFromCodeCoverage]
public sealed class PostgresDatabaseCollection : ICollectionFixture<PostgresDatabaseCollection.ContainerFixture>, IClassFixture<PostgresDatabaseFixture> {
    public const string Name = "postgres-database";

    [ExcludeFromCodeCoverage]
    public sealed class ContainerFixture : IAsyncLifetime {
        private PostgreSqlContainer? _container;
        private string? _skipReason;

        public async Task InitializeAsync() {
            if (!DockerAvailability.IsAvailable(out string? reason)) {
                _skipReason = reason;
                return;
            }

            try {
                string password = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
                _container = new PostgreSqlBuilder("postgres:17-alpine")
                    .WithDatabase("fooddiary_tests")
                    .WithUsername("postgres")
                    .WithPassword(password)
                    .WithCreateParameterModifier(parameters => {
                        parameters.HostConfig ??= new HostConfig();
                        parameters.HostConfig.PortBindings ??= new Dictionary<string, IList<PortBinding>>(StringComparer.Ordinal);
                        parameters.HostConfig.PortBindings["5432/tcp"] = [
                            new PortBinding {
                                HostIP = IPAddress.Loopback.ToString(),
                                HostPort = "0",
                            },
                        ];
                    })
                    .Build();

                await _container.StartAsync().ConfigureAwait(false);
            } catch (Exception ex) {
                _skipReason = $"Docker/PostgreSQL test container is unavailable: {ex.Message}";
            }
        }

        public async Task DisposeAsync() {
            if (_container is not null) {
                await _container.DisposeAsync().AsTask().ConfigureAwait(false);
            }
        }

        internal string GetConnectionString() {
            if (!string.IsNullOrWhiteSpace(_skipReason)) {
                throw new InvalidOperationException(_skipReason);
            }

            return _container?.GetConnectionString() ?? throw new InvalidOperationException("Docker/PostgreSQL test container was not initialized.");
        }
    }
}
