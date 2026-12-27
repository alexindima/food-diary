using System.Net;
using Docker.DotNet.Models;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using FoodDiary.Modules.Export.Infrastructure;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.DependencyInjection;
using StackExchange.Redis;
using Testcontainers.Redis;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class RedisCycleExportCodeStoreIntegrationTests {
    private const string Binding = "session|2026-01-01|2026-01-31|email";
    private const string Code = "012345";

    [RequiresDockerFact]
    public async Task Replicas_ShareIssueAndAttemptLimits_AndRedeemOnlyOnceAsync() {
        await using RedisContainer container = new RedisBuilder("redis:7-alpine")
            .WithCreateParameterModifier(parameters => {
                parameters.HostConfig ??= new HostConfig();
                parameters.HostConfig.PortBindings ??= new Dictionary<string, IList<PortBinding>>(StringComparer.Ordinal);
                parameters.HostConfig.PortBindings["6379/tcp"] = [new PortBinding { HostIP = IPAddress.Loopback.ToString(), HostPort = "0" }];
            }).Build();
        await container.StartAsync();
        await using IConnectionMultiplexer first = await ConnectionMultiplexer.ConnectAsync(container.GetConnectionString());
        await using IConnectionMultiplexer second = await ConnectionMultiplexer.ConnectAsync(container.GetConnectionString());
        var protection = new EphemeralDataProtectionProvider();
        await using ServiceProvider firstProvider = CreateProvider(first, protection);
        await using ServiceProvider secondProvider = CreateProvider(second, protection);
        ICycleExportCodeStore[] stores = [
            firstProvider.GetRequiredService<ICycleExportCodeStore>(),
            secondProvider.GetRequiredService<ICycleExportCodeStore>(),
        ];

        var user = Guid.NewGuid();
        var challenge = Guid.NewGuid();
        bool[] issued = await Task.WhenAll(Enumerable.Range(0, 16).Select(i =>
            stores[i % 2].TryIssueAsync(user, challenge, Binding, Code, CancellationToken.None)));
        Assert.Single(issued, success => success);

        RedisKey key = $"fooddiary:cycle-export-code:v1:{user:N}";
        RedisValue stored = await second.GetDatabase().StringGetAsync(key);
        Assert.True(stored.HasValue);
        Assert.DoesNotContain(Binding, stored.ToString(), StringComparison.Ordinal);
        Assert.DoesNotContain($"\"{Code}\"", stored.ToString(), StringComparison.Ordinal);
        TimeSpan? ttl = await second.GetDatabase().KeyTimeToLiveAsync(key);
        Assert.NotNull(ttl);
        Assert.InRange(ttl.Value.TotalSeconds, 1, 3600);

        bool[] redemptions = await Task.WhenAll(Enumerable.Range(0, 16).Select(i =>
            stores[i % 2].TryConsumeAsync(user, challenge, Binding, Code, CancellationToken.None)));
        Assert.Single(redemptions, success => success);
        Assert.False(await stores[1].TryIssueAsync(user, Guid.NewGuid(), Binding, Code, CancellationToken.None));

        var anotherUser = Guid.NewGuid();
        Assert.True(await stores[0].TryIssueAsync(anotherUser, challenge, Binding, Code, CancellationToken.None));
        bool[] guesses = await Task.WhenAll(Enumerable.Range(0, ICycleExportCodeStore.MaxAttempts).Select(i =>
            stores[i % 2].TryConsumeAsync(anotherUser, challenge, Binding, "543210", CancellationToken.None)));
        Assert.All(guesses, success => Assert.False(success));
        Assert.False(await stores[1].TryConsumeAsync(anotherUser, challenge, Binding, Code, CancellationToken.None));
    }

    private static ServiceProvider CreateProvider(IConnectionMultiplexer connection, IDataProtectionProvider protection) =>
        new ServiceCollection()
            .AddSingleton(connection)
            .AddSingleton(protection)
            .AddSingleton(TimeProvider.System)
            .AddCycleExportCodeStore(useRedis: true)
            .BuildServiceProvider();
}
