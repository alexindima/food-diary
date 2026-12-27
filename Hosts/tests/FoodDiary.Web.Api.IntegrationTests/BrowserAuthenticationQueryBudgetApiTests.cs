using System.Collections.Concurrent;
using System.Data;
using System.Data.Common;
using System.Net;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class BrowserAuthenticationQueryBudgetApiTests(ApiWebApplicationFactory factory) : IClassFixture<ApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task FreshSessionRequest_UsesTwoAuthenticationReadsAndDoesNotLoadCredentialOrProfileColumns(bool pollRecognitionOutsideRequest) {
        await using WebApplicationFactory<Program> isolated = CreateMeasuredHost();
        CommandCounter counter = isolated.Services.GetRequiredService<CommandCounter>();
        using HttpClient browser = isolated.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using HttpResponseMessage registered = await browser.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest($"query-budget-{Guid.NewGuid():N}@example.com", "Password123!", "en"));
        registered.EnsureSuccessStatusCode();
        counter.Enabled = true;
        if (pollRecognitionOutsideRequest) {
            // Reproduce a notifier poll during measurement without depending on its timer.
            await using AsyncServiceScope pollingScope = isolated.Services.CreateAsyncScope();
            await pollingScope.ServiceProvider.GetRequiredService<IFoodRecognitionJobReader>()
                .GetUpdatesAsync(DateTime.UtcNow, CancellationToken.None);
        }
        using HttpResponseMessage listed = await browser.GetAsync("/api/v1/auth/sessions");
        counter.Enabled = false;
        Assert.Equal(HttpStatusCode.OK, listed.StatusCode);
        string[] commands = [.. counter.Commands];
        Assert.True(commands.Length == 4,
            $"A fresh session listing must need two authentication reads and its two guarded-listing queries. Observed SQL commands: {commands.Length}.{Environment.NewLine}{string.Join(Environment.NewLine, commands)}");
        foreach (string command in commands) {
            Assert.DoesNotContain("\"Password\"", command, StringComparison.Ordinal);
            Assert.DoesNotContain("\"UserPreferences\"", command, StringComparison.Ordinal);
            Assert.DoesNotContain("\"UserNutritionProfiles\"", command, StringComparison.Ordinal);
        }
    }

    [RequiresDockerFact]
    public async Task ProfileQueries_UseOneActiveProfileAndRetainSessionChecks() {
        await using WebApplicationFactory<Program> isolated = CreateMeasuredHost();
        CommandCounter counter = isolated.Services.GetRequiredService<CommandCounter>();
        using HttpClient browser = isolated.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using HttpResponseMessage registration = await browser.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest($"profile-budget-{Guid.NewGuid():N}@example.com", "Password123!", "en"));
        registration.EnsureSuccessStatusCode();
        await browser.GrantHealthTrackingConsentAsync();
        counter.Enabled = true;
        foreach ((string path, int expected) in new[] {
            ("/api/v1/notifications", 4),
            ("/api/v1/notifications/unread-count", 4),
            ("/api/v1/notifications/preferences", 3),
        }) {
            counter.Path = path;
            counter.Commands.Clear();
            using HttpResponseMessage response = await browser.GetAsync(path);
            response.EnsureSuccessStatusCode();
            Assert.Equal(expected, counter.Commands.Count);
            Assert.Single(counter.Commands, static sql => sql.Contains("\"UserPreferences\"", StringComparison.Ordinal));
        }

        counter.Path = "/api/v1/statistics/diary-summary";
        counter.SnapshotOnly = true;
        counter.Commands.Clear();
        using HttpResponseMessage diary = await browser.GetAsync(counter.Path + "?days=7");
        diary.EnsureSuccessStatusCode();
        Assert.Equal(4, counter.Commands.Count);

        counter.Path = "/api/v1/dashboard";
        counter.Commands.Clear();
        using HttpResponseMessage dashboard = await browser.GetAsync(counter.Path + "?date=2026-10-30T00:00:00.000Z&trendDays=30&page=1&limit=10");
        dashboard.EnsureSuccessStatusCode();
        Assert.Single(counter.Commands, static sql => sql.Contains("\"HydrationEntries\"", StringComparison.Ordinal));
        Assert.DoesNotContain(counter.Commands, static sql => sql.StartsWith("SELECT EXISTS", StringComparison.OrdinalIgnoreCase) &&
            sql.Contains("FROM \"Users\"", StringComparison.Ordinal));
        Assert.DoesNotContain(counter.Commands, static sql => sql.StartsWith("SELECT count(", StringComparison.OrdinalIgnoreCase) &&
            sql.Contains("FROM \"Meals\"", StringComparison.Ordinal));
    }

    private WebApplicationFactory<Program> CreateMeasuredHost() =>
        factory.WithWebHostBuilder(builder => builder.ConfigureServices(services => {
            services.AddHttpContextAccessor();
            services.AddSingleton<CommandCounter>();
            services.AddDbContext<SharedPersistenceDbContext>((provider, options) =>
                options.AddInterceptors(provider.GetRequiredService<CommandCounter>()));
        }));

    [ExcludeFromCodeCoverage]
    private sealed class CommandCounter(IHttpContextAccessor httpContextAccessor) : DbCommandInterceptor {
        public bool Enabled { get; set; }
        public string Path { get; set; } = "/api/v1/auth/sessions";
        public bool SnapshotOnly { get; set; }
        public ConcurrentQueue<string> Commands { get; } = new();
        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command, CommandEventData eventData,
            InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default) {
            if (Enabled && httpContextAccessor.HttpContext?.Request.Path == Path &&
                (!SnapshotOnly || command.Transaction?.IsolationLevel == IsolationLevel.RepeatableRead)) {
                Commands.Enqueue(command.CommandText);
            }
            return ValueTask.FromResult(result);
        }
    }
}
