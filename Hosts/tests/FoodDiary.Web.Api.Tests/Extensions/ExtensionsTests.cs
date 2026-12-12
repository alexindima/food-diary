using FoodDiary.Authentication.Contracts.Authentication.Abstractions;
using System.Reflection;
using FoodDiary.Presentation.Api.Telemetry;
using FoodDiary.Web.Api.Extensions;
using FoodDiary.Web.Api.Services;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.Caching.StackExchangeRedis;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using StackExchange.Redis;

namespace FoodDiary.Web.Api.Tests.Extensions;

[ExcludeFromCodeCoverage]
public sealed class ExtensionsTests {
    [Fact]
    public void ApiPipelineHealthCheckPredicates_SelectExpectedRegistrations() {
        MethodInfo? excludeHealthChecks = typeof(ApiApplicationBuilderExtensions).GetMethod(
            "ExcludeHealthChecks",
            BindingFlags.NonPublic | BindingFlags.Static);
        MethodInfo? isReadyHealthCheck = typeof(ApiApplicationBuilderExtensions).GetMethod(
            "IsReadyHealthCheck",
            BindingFlags.NonPublic | BindingFlags.Static);
        HealthCheckRegistration readyRegistration = CreateHealthCheckRegistration("postgresql", ["ready"]);
        HealthCheckRegistration liveOnlyRegistration = CreateHealthCheckRegistration("self", []);

        bool liveIncludesReady = (bool)excludeHealthChecks!.Invoke(null, [readyRegistration])!;
        bool readyIncludesReady = (bool)isReadyHealthCheck!.Invoke(null, [readyRegistration])!;
        bool readyIncludesLiveOnly = (bool)isReadyHealthCheck.Invoke(null, [liveOnlyRegistration])!;

        Assert.False(liveIncludesReady);
        Assert.True(readyIncludesReady);
        Assert.False(readyIncludesLiveOnly);
    }

    [Fact]
    public void UseApiPipeline_InProduction_ConfiguresHostPipeline() {
        WebApplicationBuilder builder = WebApplication.CreateBuilder(new WebApplicationOptions {
            EnvironmentName = Environments.Production,
        });
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["ConnectionStrings:DefaultConnection"] = "Host=localhost;Database=fooddiary;Username=postgres;Password=test",
            ["Jwt:SecretKey"] = "integration-tests-jwt-secret-key-123",
            ["Jwt:Issuer"] = "FoodDiaryApi",
            ["Jwt:Audience"] = "FoodDiaryClient",
            ["Jwt:ExpirationMinutes"] = "60",
            ["Jwt:RefreshTokenExpirationDays"] = "7",
            ["Jwt:RememberMeRefreshTokenExpirationDays"] = "90",
            ["HttpsRedirection:Enabled"] = "true",
            ["TelegramBot:ApiSecret"] = "",
            ["Cors:Origins:0"] = "http://localhost:4200",
        });
        builder.Services.AddApiServices(builder.Configuration);
        using WebApplication app = builder.Build();

        WebApplication configured = app.UseApiPipeline();

        Assert.Same(app, configured);
    }

    [Fact]
    public void AddApiServices_WithRedisConnection_RegistersRedisDistributedCache() {
        var services = new ServiceCollection();
        IConfiguration configuration = CreateApiConfiguration(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["ConnectionStrings:Redis"] = "localhost:6379",
        });

        services.AddApiServices(configuration);

        ServiceDescriptor cacheDescriptor = Assert.Single(
            services,
            descriptor => descriptor.ServiceType == typeof(IDistributedCache));
        Assert.Contains("RedisCache", cacheDescriptor.ImplementationType?.Name, StringComparison.Ordinal);
        using ServiceProvider provider = services.BuildServiceProvider();
        RedisCacheOptions options = provider.GetRequiredService<IOptions<RedisCacheOptions>>().Value;
        Assert.Equal("localhost:6379", options.Configuration);
        Assert.Equal("fooddiary:", options.InstanceName);
        ServiceDescriptor ssoStoreDescriptor = Assert.Single(
            services,
            descriptor => descriptor.ServiceType == typeof(IAdminSsoCodeStore));
        Assert.Equal(typeof(RedisAdminSsoCodeStore), ssoStoreDescriptor.ImplementationType);
    }

    [Fact]
    public async Task AddApiServices_WithRedisConnection_ConfiguresRedisConnectionFactory() {
        var services = new ServiceCollection();
        IConfiguration configuration = CreateApiConfiguration(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["ConnectionStrings:Redis"] = "localhost:0,connectTimeout=1,abortConnect=true",
        });

        services.AddApiServices(configuration);
        await using ServiceProvider provider = services.BuildServiceProvider();
        RedisCacheOptions options = provider.GetRequiredService<IOptions<RedisCacheOptions>>().Value;

        Assert.NotNull(options.ConnectionMultiplexerFactory);
        await Assert.ThrowsAsync<RedisConnectionException>(() => options.ConnectionMultiplexerFactory());
        Assert.Throws<RedisConnectionException>(() => provider.GetRequiredService<IConnectionMultiplexer>());
    }

    [Fact]
    public void AddApiServices_WithoutRedisConnectionOutsideDevelopment_Throws() {
        var services = new ServiceCollection();
        Dictionary<string, string?> overrides = [with(StringComparer.Ordinal)];
        IConfiguration configuration = CreateApiConfiguration(overrides);

        InvalidOperationException ex = Assert.Throws<InvalidOperationException>(() =>
            services.AddApiServices(configuration, new StubHostEnvironment(Environments.Production)));

        Assert.Equal("ConnectionStrings:Redis is required outside Development.", ex.Message);
    }

    [Fact]
    public void UseApiPipeline_OperationalEndpointsSuppressSuccessfulAccessLogs() {
        WebApplicationBuilder builder = WebApplication.CreateBuilder(new WebApplicationOptions {
            EnvironmentName = Environments.Production,
        });
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["ConnectionStrings:DefaultConnection"] = "Host=localhost;Database=fooddiary;Username=postgres;Password=test",
            ["Jwt:SecretKey"] = "integration-tests-jwt-secret-key-123",
            ["Jwt:Issuer"] = "FoodDiaryApi",
            ["Jwt:Audience"] = "FoodDiaryClient",
            ["Jwt:ExpirationMinutes"] = "60",
            ["Jwt:RefreshTokenExpirationDays"] = "7",
            ["Jwt:RememberMeRefreshTokenExpirationDays"] = "90",
            ["TelegramBot:ApiSecret"] = "",
            ["Cors:Origins:0"] = "http://localhost:4200",
        });
        builder.Services.AddApiServices(builder.Configuration);
        using WebApplication app = builder.Build();

        app.UseApiPipeline();

        foreach (string route in new[] { "/health/live", "/health/ready" }) {
            RouteEndpoint endpoint = Assert.Single(
                ((IEndpointRouteBuilder)app).DataSources.SelectMany(dataSource => dataSource.Endpoints).OfType<RouteEndpoint>(),
                candidate => RouteMatches(candidate, route));
            Assert.NotNull(endpoint.Metadata.GetMetadata<SuppressRequestAccessLogAttribute>());
        }
    }

    private static bool RouteMatches(RouteEndpoint endpoint, string expectedRoute) {
        string? actualRoute = endpoint.RoutePattern.RawText;
        return string.Equals(NormalizeRoute(actualRoute), NormalizeRoute(expectedRoute), StringComparison.Ordinal);
    }

    private static string? NormalizeRoute(string? route) =>
        route is null ? null : $"/{route.TrimStart('/')}";

    private static IConfiguration CreateApiConfiguration(Dictionary<string, string?> overrides) {
        var values = new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["ConnectionStrings:DefaultConnection"] = "Host=localhost;Database=fooddiary;Username=postgres;Password=test",
            ["Jwt:SecretKey"] = "integration-tests-jwt-secret-key-123",
            ["Jwt:Issuer"] = "FoodDiaryApi",
            ["Jwt:Audience"] = "FoodDiaryClient",
            ["Jwt:ExpirationMinutes"] = "60",
            ["Jwt:RefreshTokenExpirationDays"] = "7",
            ["Jwt:RememberMeRefreshTokenExpirationDays"] = "90",
            ["TelegramBot:ApiSecret"] = "",
            ["Cors:Origins:0"] = "http://localhost:4200",
        };
        foreach ((string key, string? value) in overrides) {
            values[key] = value;
        }

        return new ConfigurationBuilder()
            .AddInMemoryCollection(values)
            .Build();
    }

    private static HealthCheckRegistration CreateHealthCheckRegistration(string name, IReadOnlyCollection<string> tags) =>
        new(
            name,
            new HealthyCheck(),
            failureStatus: null,
            tags);

    [ExcludeFromCodeCoverage]
    private sealed class HealthyCheck : IHealthCheck {
        public Task<HealthCheckResult> CheckHealthAsync(
            HealthCheckContext context,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(HealthCheckResult.Healthy());
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubHostEnvironment(string environmentName) : IHostEnvironment {
        public string EnvironmentName { get; set; } = environmentName;
        public string ApplicationName { get; set; } = "FoodDiary.Web.Api.IntegrationTests";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
