using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Persistence.Runtime.Persistence;
using System.Net;
using System.Security.Cryptography;
using Docker.DotNet.Models;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Hosting;
using Npgsql;
using Testcontainers.PostgreSql;
using FoodDiary.Authentication.Contracts.Authentication.Common;

namespace FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

[ExcludeFromCodeCoverage]
public class PostgresApiWebApplicationFactory : WebApplicationFactory<Program>, IAsyncLifetime {
    public PostgresApiWebApplicationFactory() {
        ClientOptions.HandleCookies = false;
    }

    protected override void ConfigureClient(HttpClient client) {
        base.ConfigureClient(client);
        client.DefaultRequestHeaders.Add("X-Requested-With", "XMLHttpRequest");
    }

    private PostgreSqlContainer? _container;
    private string? _connectionString;

    public TestEmailSender EmailSender { get; } = new();

    public async Task InitializeAsync() {
        if (!DockerAvailability.IsAvailable(out _)) {
            return;
        }

        string password = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        _container = new PostgreSqlBuilder("postgres:17-alpine")
            .WithDatabase("fooddiary_api_tests")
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

        var connectionStringBuilder = new NpgsqlConnectionStringBuilder(_container.GetConnectionString()) {
            Database = $"fooddiary_api_test_{Guid.NewGuid():N}",
        };

        await CreateDatabaseAsync(connectionStringBuilder.Database).ConfigureAwait(false);
        _connectionString = connectionStringBuilder.ConnectionString;
        await PrepareDatabaseAsync(_connectionString).ConfigureAwait(false);
    }

    protected virtual Task PrepareDatabaseAsync(string connectionString) => Task.CompletedTask;

    public new async Task DisposeAsync() {
        EmailSender.Clear();
        await base.DisposeAsync().ConfigureAwait(false);
        if (_container is not null) {
            await _container.DisposeAsync().AsTask().ConfigureAwait(false);
        }
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder) {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Redis", string.Empty);
        builder.ConfigureLogging(logging => logging.Services.RemoveAll<ILoggerProvider>());
        builder.ConfigureAppConfiguration((_, configBuilder) => TestConfiguration.Add(configBuilder));

        builder.ConfigureServices(services => {
            services.RemoveAll<IImageStorageService>();
            services.RemoveAll<IEmailSender>();
            services.RemoveAll<IEmailTransport>();
            services.RemoveAll<TestEmailSender>();
            services.RemoveAll<IPasswordHasher>();

            services.AddDbContext<SharedPersistenceDbContext>((_, options) =>
                options.UseNpgsql(GetRequiredConnectionString()));
            services.AddSingleton<IImageStorageService, TestImageStorageService>();
            services.AddSingleton(EmailSender);
            services.AddSingleton<IEmailSender>(EmailSender);
            services.AddSingleton(Substitute.For<IEmailTransport>());
            services.AddSingleton<IPasswordHasher, TestPasswordHasher>();
        });
    }

    protected override IHost CreateHost(IHostBuilder builder) {
        IHost host = base.CreateHost(builder);

        using IServiceScope scope = host.Services.CreateScope();
        FoodDiaryDbContext dbContext = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        dbContext.Database.Migrate();

        return host;
    }

    private async Task CreateDatabaseAsync(string databaseName) {
        var connection = new NpgsqlConnection(_container!.GetConnectionString());
        await using (connection.ConfigureAwait(false)) {
            await connection.OpenAsync().ConfigureAwait(false);

            NpgsqlCommand command = connection.CreateCommand();
            await using (command.ConfigureAwait(false)) {
                command.CommandText = $"CREATE DATABASE \"{databaseName}\"";
                await command.ExecuteNonQueryAsync().ConfigureAwait(false);
            }
        }
    }

    private string GetRequiredConnectionString() =>
        _connectionString ?? throw new InvalidOperationException("PostgreSQL integration database was not initialized.");
}
