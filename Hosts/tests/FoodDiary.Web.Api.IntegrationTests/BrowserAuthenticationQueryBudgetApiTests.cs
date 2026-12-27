using System.Collections.Concurrent;
using System.Data;
using System.Data.Common;
using System.Net;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Presentation.Responses;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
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
            ("/api/v1/notifications/overview", 4),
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
        Assert.Single(counter.Commands, static sql => sql.Contains("\"WeightEntries\"", StringComparison.Ordinal));
        Assert.Single(counter.Commands, static sql => sql.Contains("\"ExerciseEntries\"", StringComparison.Ordinal));
        Assert.DoesNotContain(counter.Commands, static sql => sql.StartsWith("SELECT EXISTS", StringComparison.OrdinalIgnoreCase) &&
            sql.Contains("FROM \"Users\"", StringComparison.Ordinal));
        Assert.DoesNotContain(counter.Commands, static sql => sql.StartsWith("SELECT count(", StringComparison.OrdinalIgnoreCase) &&
            sql.Contains("FROM \"Meals\"", StringComparison.Ordinal));
    }

    [RequiresDockerFact]
    public async Task NotificationOverview_UsesOneSnapshotForThePageAndOlderUnreadCountDuringConcurrentInsertAsync() {
        await using WebApplicationFactory<Program> isolated = CreateMeasuredHost();
        CommandCounter counter = isolated.Services.GetRequiredService<CommandCounter>();
        counter.Path = "/api/v1/notifications/overview";
        using HttpClient browser = isolated.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        using HttpResponseMessage anonymous = await browser.GetAsync(counter.Path);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        string email = $"notification-overview-{Guid.NewGuid():N}@example.com";
        using HttpResponseMessage registration = await browser.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest(email, "Password123!", "en"));
        registration.EnsureSuccessStatusCode();

        await using AsyncServiceScope writerScope = isolated.Services.CreateAsyncScope();
        FoodDiaryDbContext writer = writerScope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        UserId owner = await writer.Users.AsNoTracking().Where(user => user.Email == email).Select(user => user.Id).SingleAsync();
        for (int i = 0; i < 51; i++) {
            writer.Notifications.Add(Notification.Create(owner, NotificationTypes.FastingCompleted, "{}"));
        }
        writer.Notifications.Add(Notification.Create(owner, NotificationTypes.PasswordSetupSuggested, "{}"));
        await writer.SaveChangesAsync();

        UnreadCountHttpResponse? before = await browser.GetFromJsonAsync<UnreadCountHttpResponse>("/api/v1/notifications/unread-count");
        Assert.NotNull(before);
        Assert.True(before.Count > 50);
        var concurrent = Notification.Create(owner, NotificationTypes.FastingCompleted, "{}");
        counter.BeforeUnreadCount = async token => {
            // Exclude the independent writer from the request's read budget.
            counter.Enabled = false;
            try {
                writer.Notifications.Add(concurrent);
                await writer.SaveChangesAsync(token);
            } finally {
                counter.Enabled = true;
            }
        };
        counter.Enabled = true;
        NotificationOverviewHttpResponse? overview = await browser.GetFromJsonAsync<NotificationOverviewHttpResponse>(counter.Path);
        counter.Enabled = false;

        Assert.NotNull(overview);
        Assert.Multiple(
            () => Assert.Equal(5, counter.Commands.Count),
            () => Assert.Single(counter.Commands, static sql => sql.Contains("\"UserPreferences\"", StringComparison.Ordinal)),
            () => Assert.Equal(50, overview.Items.Count),
            () => Assert.DoesNotContain(overview.Items, item => item.Id == concurrent.Id.Value ||
                string.Equals(item.Type, NotificationTypes.PasswordSetupSuggested, StringComparison.Ordinal)),
            () => Assert.Equal(before.Count, overview.UnreadCount));
        UnreadCountHttpResponse? after = await browser.GetFromJsonAsync<UnreadCountHttpResponse>("/api/v1/notifications/unread-count");
        Assert.NotNull(after);
        Assert.Equal(before.Count + 1, after.Count);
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
        public Func<CancellationToken, Task>? BeforeUnreadCount { get; set; }
        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(DbCommand command, CommandEventData eventData,
            InterceptionResult<DbDataReader> result, CancellationToken cancellationToken = default) {
            if (Enabled && httpContextAccessor.HttpContext?.Request.Path == Path &&
                (!SnapshotOnly || command.Transaction?.IsolationLevel == IsolationLevel.RepeatableRead)) {
                Commands.Enqueue(command.CommandText);
                if (BeforeUnreadCount is { } insert && command.CommandText.StartsWith("SELECT count(", StringComparison.OrdinalIgnoreCase) &&
                    command.CommandText.Contains("FROM \"Notifications\"", StringComparison.Ordinal)) {
                    BeforeUnreadCount = null;
                    Assert.Equal(IsolationLevel.RepeatableRead, command.Transaction?.IsolationLevel);
                    await insert(cancellationToken);
                }
            }
            return result;
        }
    }
}
