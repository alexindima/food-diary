using System.Diagnostics;
using System.Net;
using Xunit.Abstractions;
using Polly.CircuitBreaker;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Options;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

namespace FoodDiary.Modules.Ai.Infrastructure.Tests.Integrations;

[ExcludeFromCodeCoverage]
public sealed class ProviderRegistrationTests(ITestOutputHelper output) {
    [Fact]
    public void AddProvider_ResolvesIndependentlyAndPreservesClientContract() {
        var services = new ServiceCollection();
        services.AddLogging();
        TimeProvider clock = TimeProvider.System;
        services.AddSingleton(clock);
        IConfiguration configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {

        }).Build();

        Assert.Same(services, services.AddAiProvider(configuration));
        using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true, ValidateOnBuild = true });
        using IServiceScope scope = provider.CreateScope();
        IWeeklyAnalysisClient weekly = scope.ServiceProvider.GetRequiredService<IWeeklyAnalysisClient>();
        Assert.IsType<OpenAiFoodClient>(weekly);
        Assert.Equal(new OpenAiOptions().TextModel, weekly.WeeklyModel);
        IOpenAiFoodClient client = scope.ServiceProvider.GetRequiredService<IOpenAiFoodClient>();

        Assert.Multiple(
            () => Assert.IsType<OpenAiFoodClient>(client),
            () => Assert.Equal("FoodDiary.Modules.Ai.Infrastructure", client.GetType().Assembly.GetName().Name),
            () => Assert.Equal("FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi.OpenAiFoodClient", client.GetType().FullName),
            () => Assert.Equal("FoodDiary.Modules.Ai.Infrastructure", typeof(OpenAiOptions).Assembly.GetName().Name),
            () => Assert.Equal("FoodDiary.Modules.Ai.Infrastructure.Providers.Options.OpenAiOptions", typeof(OpenAiOptions).FullName),
            () => Assert.Same(clock, provider.GetRequiredService<TimeProvider>()));
        using HttpClient httpClient = provider.GetRequiredService<IHttpClientFactory>().CreateClient(nameof(IOpenAiFoodClient));
        Assert.Equal(TimeSpan.FromSeconds(60), httpClient.Timeout);

    }

    [Theory]
    [InlineData(100)]
    [InlineData(1000)]
    public async Task InteractiveRequests_StayAvailableUnderThreeBackgroundWorkers(int users) {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddAiProvider(new ConfigurationBuilder().Build());
        services.AddHttpClient(nameof(IWeeklyAnalysisClient)).ConfigurePrimaryHttpMessageHandler(() => new FakeProvider());
        services.AddHttpClient(nameof(IOpenAiFoodClient)).ConfigurePrimaryHttpMessageHandler(() => new FakeProvider());
        await using ServiceProvider provider = services.BuildServiceProvider();
        IHttpClientFactory clients = provider.GetRequiredService<IHttpClientFactory>();
        using HttpClient weekly = clients.CreateClient(nameof(IWeeklyAnalysisClient));
        using HttpClient interactive = clients.CreateClient(nameof(IOpenAiFoodClient));
        var target = new Uri("https://example.invalid/");
        async Task<double> MeasureAsync() {
            var durations = new List<double>();
            for (int i = 0; i < 30; i++) {
                long start = Stopwatch.GetTimestamp();
                using HttpResponseMessage result = await interactive.GetAsync(target);
                Assert.True(result.IsSuccessStatusCode);
                durations.Add(Stopwatch.GetElapsedTime(start).TotalMilliseconds);
            }
            return durations.Order().ElementAt(28);
        }

        double baseline = await MeasureAsync();
        var elapsed = Stopwatch.StartNew();
        Task reports = Parallel.ForEachAsync(Enumerable.Range(0, users), new ParallelOptions { MaxDegreeOfParallelism = 3 },
            async (_, token) => {
                using HttpResponseMessage count = await weekly.GetAsync(target, token);
                using HttpResponseMessage send = await weekly.GetAsync(target, token);
                Assert.True(count.IsSuccessStatusCode && send.IsSuccessStatusCode);
            });
        double loaded = await MeasureAsync();
        await reports;
        output.WriteLine("Reports {0}, elapsed {1} ms, interactive p95 idle {2:F2} ms and loaded {3:F2} ms",
            users, elapsed.ElapsedMilliseconds, baseline, loaded);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FakeProvider : HttpMessageHandler {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            await Task.Delay(1, cancellationToken);
            return new HttpResponseMessage(HttpStatusCode.OK);
        }
    }

    [Fact]
    public async Task WeeklyThrottle_DoesNotTripTheInteractiveCircuit() {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddAiProvider(new ConfigurationBuilder().Build());
        services.AddHttpClient(nameof(IWeeklyAnalysisClient)).ConfigurePrimaryHttpMessageHandler(() =>
            new ResponseHandler(HttpStatusCode.TooManyRequests));
        services.AddHttpClient(nameof(IOpenAiFoodClient)).ConfigurePrimaryHttpMessageHandler(() =>
            new ResponseHandler(HttpStatusCode.OK));
        await using ServiceProvider provider = services.BuildServiceProvider();
        IHttpClientFactory clients = provider.GetRequiredService<IHttpClientFactory>();
        using HttpClient weekly = clients.CreateClient(nameof(IWeeklyAnalysisClient));
        using HttpClient interactive = clients.CreateClient(nameof(IOpenAiFoodClient));
        var target = new Uri("https://example.invalid/");
        for (int attempt = 0; attempt < 3; attempt++) {
            using HttpResponseMessage throttled = await weekly.GetAsync(target);
            Assert.Equal(HttpStatusCode.TooManyRequests, throttled.StatusCode);
        }
        await Assert.ThrowsAnyAsync<BrokenCircuitException>(() => weekly.GetAsync(target));
        using HttpResponseMessage result = await interactive.GetAsync(target);
        Assert.True(result.IsSuccessStatusCode);
    }

    [ExcludeFromCodeCoverage]
    private sealed class ResponseHandler(HttpStatusCode code) : HttpMessageHandler {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(code));
    }

    [Fact]
    public void AddProvider_InvalidConfigurationRetainsValidationMessage() {
        var services = new ServiceCollection();
        services.AddLogging();
        IConfiguration configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["OpenAi:MaxOutputTokens"] = "0",
        }).Build();
        services.AddAiProvider(configuration);
        using ServiceProvider provider = services.BuildServiceProvider();

        OptionsValidationException failure = Assert.Throws<OptionsValidationException>(() => provider.GetRequiredService<IOptions<OpenAiOptions>>().Value);

        Assert.Equal(["OpenAi:MaxOutputTokens must be between 1 and 32768."], failure.Failures, StringComparer.Ordinal);
    }
}
