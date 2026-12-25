using FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs.Requests;
using FoodDiary.Modules.Fasting.Domain.Enums;
using System.Net;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Fasting.Presentation.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using System.Text.Json;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class FastingApiIntegrationTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task LogsEndpoint_StoresOnlyAuthenticatedFastingEvents() {
        User user = await SeedUserAsync();
        using HttpClient anonymous = factory.CreateClient();
        using HttpClient authenticated = CreateAuthenticatedClient(user);
        string anonymousSessionId = Guid.NewGuid().ToString("N");
        string authenticatedSessionId = Guid.NewGuid().ToString("N");

        using HttpResponseMessage anonymousResponse = await anonymous.PostAsJsonAsync("/api/v1/logs", Started(anonymousSessionId));
        using HttpResponseMessage authenticatedResponse = await authenticated.PostAsJsonAsync("/api/v1/logs", Started(authenticatedSessionId));

        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.NoContent, anonymousResponse.StatusCode),
            () => Assert.Equal(HttpStatusCode.NoContent, authenticatedResponse.StatusCode));
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext dbContext = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var events = await dbContext.FastingTelemetryEvents
            .AsNoTracking()
            .Where(item => item.SessionId == anonymousSessionId || item.SessionId == authenticatedSessionId)
            .Select(item => new { item.Name, item.SessionId, item.PlannedDurationHours })
            .ToListAsync();
        var stored = Assert.Single(events);
        Assert.Multiple(
            () => Assert.Equal(authenticatedSessionId, stored.SessionId),
            () => Assert.Equal("fasting.session.started", stored.Name),
            () => Assert.Equal(16, stored.PlannedDurationHours));

        static ClientTelemetryLogHttpRequest Started(string sessionId) => new(
            "user_action", "fasting.session.started", "info", DateTime.UtcNow.ToString("O"),
            Details: JsonSerializer.SerializeToElement(new { sessionId, plannedDurationHours = 16 }));
    }

    [RequiresDockerFact]
    public async Task GetCurrent_WhenNoSession_ReturnsNoContent() {
        User user = await SeedUserAsync();
        HttpClient client = CreateAuthenticatedClient(user);

        HttpResponseMessage response = await client.GetAsync("/api/v1/fasting/current");
        string content = await response.Content.ReadAsStringAsync();

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Empty(content);
    }

    [RequiresDockerFact]
    public async Task GetOverview_WithActiveSession_ReturnsCurrentStatsAlertsAndHistory() {
        User user = await SeedUserAsync();
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, DateTime.UtcNow.AddDays(-5));
        var completed = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, DateTime.UtcNow.AddDays(-2), 1, 16);
        completed.UpdateCheckIn(4, 4, 4, ["headache"], "completed", DateTime.UtcNow.AddDays(-2).AddHours(8));
        completed.Complete(DateTime.UtcNow.AddDays(-2).AddHours(16));
        var current = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, DateTime.UtcNow.AddHours(-13), 2, 16);

        await SeedFastingDataAsync(plan, completed, current);

        HttpClient client = CreateAuthenticatedClient(user);
        HttpResponseMessage response = await client.GetAsync("/api/v1/fasting/overview");
        FastingOverviewPayload? payload = await response.Content.ReadFromJsonAsync<FastingOverviewPayload>();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotNull(payload);
        Assert.NotNull(payload.CurrentSession);
        Assert.Equal(current.Id.Value, payload.CurrentSession!.Id);
        Assert.Equal(1, payload.Stats.TotalCompleted);
        Assert.Contains(payload.Insights.Alerts, x => string.Equals(x.Id, "mid", StringComparison.Ordinal));
        Assert.NotEmpty(payload.History.Data);
    }

    [RequiresDockerFact]
    public async Task UpdateCheckIn_PersistsCheckIn_AndCurrentReturnsIt() {
        User user = await SeedUserAsync();
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, DateTime.UtcNow.AddHours(-6));
        var current = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, DateTime.UtcNow.AddHours(-6), 1, 16);
        await SeedFastingDataAsync(plan, current);

        HttpClient client = CreateAuthenticatedClient(user);
        HttpResponseMessage updateResponse = await client.PutAsJsonAsync(
            $"/api/v1/fasting/current/check-in?expectedSessionId={current.Id.Value}&expectedCheckInCount=0",
            new UpdateFastingCheckInHttpRequest(2, 4, 4, ["weakness"], "holding steady"));
        FastingSessionPayload? updated = await updateResponse.Content.ReadFromJsonAsync<FastingSessionPayload>();

        Assert.Equal(HttpStatusCode.OK, updateResponse.StatusCode);
        Assert.NotNull(updated);
        Assert.NotNull(updated.CheckInAtUtc);
        Assert.Single(updated.CheckIns);
        Assert.Equal("holding steady", updated.CheckIns[0].Notes);

        HttpResponseMessage currentResponse = await client.GetAsync("/api/v1/fasting/current");
        FastingSessionPayload? currentPayload = await currentResponse.Content.ReadFromJsonAsync<FastingSessionPayload>();

        Assert.Equal(HttpStatusCode.OK, currentResponse.StatusCode);
        Assert.NotNull(currentPayload);
        Assert.Single(currentPayload.CheckIns);
        Assert.Equal("weakness", Assert.Single(currentPayload.CheckIns[0].Symptoms));

        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext dbContext = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        Assert.Single(dbContext.FastingCheckIns.Where(x => x.UserId == user.Id));
    }

    [RequiresDockerFact]
    public async Task CheckIn_RequiresObservedPositionAndPreservesFullHistoryAcrossWritesAsync() {
        User user = await SeedUserAsync();
        DateTime started = DateTime.UtcNow.AddHours(-1);
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, started);
        var session = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, started, 1, 36);
        await SeedFastingDataAsync(plan, session);
        using HttpClient client = CreateAuthenticatedClient(user);
        const string route = "/api/v1/fasting/current/check-in";
        string sessionQuery = $"?expectedSessionId={session.Id.Value}";
        string firstUri = $"{route}{sessionQuery}&expectedCheckInCount=0";
        var request = new UpdateFastingCheckInHttpRequest(3, 3, 3, [], "steady");

        using HttpResponseMessage missingId = await client.PutAsJsonAsync(route + "?expectedCheckInCount=0", request);
        using HttpResponseMessage missingCount = await client.PutAsJsonAsync(route + sessionQuery, request);
        using HttpResponseMessage missingEndId = await client.PutAsync("/api/v1/fasting/end", content: null);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.BadRequest, missingId.StatusCode),
            () => Assert.Equal(HttpStatusCode.BadRequest, missingCount.StatusCode),
            () => Assert.Equal(HttpStatusCode.BadRequest, missingEndId.StatusCode));

        using HttpResponseMessage first = await client.PutAsJsonAsync(firstUri, request);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        using HttpResponseMessage replay = await client.PutAsJsonAsync(firstUri, request);
        Assert.Equal(HttpStatusCode.Conflict, replay.StatusCode);
        using HttpResponseMessage next = await client.PutAsJsonAsync($"{route}{sessionQuery}&expectedCheckInCount=1", request);
        Assert.Equal(HttpStatusCode.OK, next.StatusCode);
        FastingSessionPayload? saved = await next.Content.ReadFromJsonAsync<FastingSessionPayload>();
        Assert.NotNull(saved);
        Guid[] ids = [.. saved.CheckIns.Select(item => item.Id)];
        Assert.Equal(2, ids.Length);
        Assert.NotEqual(ids[0], ids[1]);

        const string duration = "/api/v1/fasting/current/duration";
        using HttpResponseMessage extend = await client.PutAsJsonAsync(
            $"{duration}{sessionQuery}&expectedDurationRevision=0", new ExtendActiveFastingHttpRequest(4));
        using HttpResponseMessage reduce = await client.PutAsJsonAsync(
            $"{duration}/reduce{sessionQuery}&expectedDurationRevision=1", new ReduceActiveFastingTargetHttpRequest(4));
        using HttpResponseMessage current = await client.GetAsync("/api/v1/fasting/current");
        using HttpResponseMessage end = await client.PutAsync("/api/v1/fasting/end" + sessionQuery + "&expectedDurationRevision=2", content: null);
        foreach (HttpResponseMessage response in new[] { extend, reduce, current, end }) {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            FastingSessionPayload? result = await response.Content.ReadFromJsonAsync<FastingSessionPayload>();
            Assert.NotNull(result);
            Assert.Equal(ids, result.CheckIns.Select(item => item.Id));
        }
    }

    [RequiresDockerFact]
    public async Task GetHistory_ReturnsPagedSessionsWithCheckIns() {
        User user = await SeedUserAsync();
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, DateTime.UtcNow.AddDays(-10));

        var latest = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, DateTime.UtcNow.AddDays(-1), 1, 16);
        latest.UpdateCheckIn(3, 4, 5, ["good"], "latest", DateTime.UtcNow.AddDays(-1).AddHours(8));
        latest.Complete(DateTime.UtcNow.AddDays(-1).AddHours(16));

        var earlier = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, DateTime.UtcNow.AddDays(-2), 2, 16);
        earlier.UpdateCheckIn(2, 3, 4, ["headache"], "earlier", DateTime.UtcNow.AddDays(-2).AddHours(8));
        earlier.Complete(DateTime.UtcNow.AddDays(-2).AddHours(16));

        var latestCheckIn = FastingCheckIn.Create(latest.Id, user.Id, 3, 4, 5, ["good"], "latest", DateTime.UtcNow.AddDays(-1).AddHours(8));
        var earlierCheckIn = FastingCheckIn.Create(earlier.Id, user.Id, 2, 3, 4, ["headache"], "earlier", DateTime.UtcNow.AddDays(-2).AddHours(8));
        await SeedFastingDataAsync(plan, latest, earlier);
        await SeedCheckInsAsync(latestCheckIn, earlierCheckIn);

        HttpClient client = CreateAuthenticatedClient(user);
        string from = Uri.EscapeDataString(DateTime.UtcNow.AddDays(-7).ToString("O"));
        string to = Uri.EscapeDataString(DateTime.UtcNow.ToString("O"));
        HttpResponseMessage response = await client.GetAsync($"/api/v1/fasting/history?from={from}&to={to}&page=1&limit=1");
        PagedPayload<FastingSessionPayload>? payload = await response.Content.ReadFromJsonAsync<PagedPayload<FastingSessionPayload>>();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Single(payload.Data);
        Assert.Equal(2, payload.TotalItems);
        Assert.Equal(2, payload.TotalPages);
        Assert.Single(payload.Data[0].CheckIns);
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task StaleSessionMutation_LeavesTheReplacementUnchanged(bool checkIn) {
        User user = await SeedUserAsync();
        DateTime startedAtUtc = DateTime.UtcNow.AddDays(-2);
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, startedAtUtc);
        var original = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, startedAtUtc, 1, 16);
        original.Complete(startedAtUtc.AddHours(16));
        var replacement = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastingWindow, startedAtUtc.AddDays(1), 2, 16);
        await SeedFastingDataAsync(plan, original, replacement);
        using HttpClient client = CreateAuthenticatedClient(user);

        string query = $"?expectedSessionId={original.Id.Value}";
        using HttpResponseMessage response = checkIn
            ? await client.PutAsJsonAsync("/api/v1/fasting/current/check-in" + query + "&expectedCheckInCount=0", new UpdateFastingCheckInHttpRequest(3, 3, 3, [], "stale"))
            : await client.PutAsync("/api/v1/fasting/end" + query + "&expectedDurationRevision=0", content: null);

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        FastingSessionPayload? current = await client.GetFromJsonAsync<FastingSessionPayload>("/api/v1/fasting/current");
        Assert.NotNull(current);
        Assert.Equal(replacement.Id.Value, current.Id);
        Assert.Null(current.EndedAtUtc);
        Assert.Empty(current.CheckIns);
    }

    [RequiresDockerFact]
    public async Task End_AfterExtension_RequiresFreshConfirmationForTheSameSession() {
        User user = await SeedUserAsync();
        DateTime start = DateTime.UtcNow.AddHours(-36);
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, start);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, start, 1, 36);
        await SeedFastingDataAsync(plan, occurrence);
        using HttpClient client = CreateAuthenticatedClient(user);
        string session = $"?expectedSessionId={occurrence.Id.Value}";
        string end = "/api/v1/fasting/end" + session;
        using HttpResponseMessage missing = await client.PutAsync(end, content: null);
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        using HttpResponseMessage extended = await client.PutAsJsonAsync(
            $"/api/v1/fasting/current/duration{session}&expectedDurationRevision=0", new ExtendActiveFastingHttpRequest(2));
        Assert.Equal(HttpStatusCode.OK, extended.StatusCode);

        using HttpResponseMessage stale = await client.PutAsync($"{end}&expectedDurationRevision=0", content: null);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        FastingSessionPayload? current = await client.GetFromJsonAsync<FastingSessionPayload>("/api/v1/fasting/current");
        Assert.NotNull(current);
        Assert.Multiple(
            () => Assert.Equal(occurrence.Id.Value, current.Id),
            () => Assert.Equal(38, current.PlannedDurationHours),
            () => Assert.Null(current.EndedAtUtc));
        using HttpResponseMessage confirmed = await client.PutAsync($"{end}&expectedDurationRevision=1", content: null);
        Assert.Equal(HttpStatusCode.OK, confirmed.StatusCode);
    }

    [RequiresDockerFact]
    public async Task ReduceDuration_WhenAdjustedTargetAlreadyReached_CompletesSession() {
        User user = await SeedUserAsync();
        DateTime startedAtUtc = DateTime.UtcNow.AddHours(-30);
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, startedAtUtc);
        var current = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, startedAtUtc, 1, 36);
        await SeedFastingDataAsync(plan, current);

        HttpClient client = CreateAuthenticatedClient(user);
        HttpResponseMessage response = await client.PutAsJsonAsync(
            $"/api/v1/fasting/current/duration/reduce?expectedSessionId={current.Id.Value}&expectedDurationRevision=0",
            new ReduceActiveFastingTargetHttpRequest(8));
        FastingSessionPayload? payload = await response.Content.ReadFromJsonAsync<FastingSessionPayload>();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.NotNull(payload);
        Assert.Equal("Completed", payload.Status);
        Assert.NotNull(payload.EndedAtUtc);
        Assert.Equal(-8, payload.AddedDurationHours);
    }

    [RequiresDockerTheory]
    [InlineData(true, 32)]
    [InlineData(false, 40)]
    public async Task DurationRetry_ChangesTargetOnceAndRequiresCurrentRevisionAsync(bool reduce, int expectedHours) {
        User user = await SeedUserAsync();
        DateTime started = DateTime.UtcNow.AddHours(-30);
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, started);
        var session = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, started, 1, 36);
        await SeedFastingDataAsync(plan, session);
        using HttpClient client = CreateAuthenticatedClient(user);
        string path = reduce ? "/api/v1/fasting/current/duration/reduce" : "/api/v1/fasting/current/duration";
        string uri = $"{path}?expectedSessionId={session.Id.Value}";
        object adjustment = reduce ? new ReduceActiveFastingTargetHttpRequest(4) : new ExtendActiveFastingHttpRequest(4);
        using HttpResponseMessage missingRevision = await client.PutAsJsonAsync(uri, adjustment);
        Assert.Equal(HttpStatusCode.BadRequest, missingRevision.StatusCode);
        using HttpResponseMessage missingSession = await client.PutAsJsonAsync($"{path}?expectedDurationRevision=0", adjustment);
        Assert.Equal(HttpStatusCode.BadRequest, missingSession.StatusCode);
        string original = $"{uri}&expectedDurationRevision=0";
        using HttpResponseMessage first = await client.PutAsJsonAsync(original, adjustment);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        using HttpResponseMessage retry = await client.PutAsJsonAsync(original, adjustment);
        Assert.Equal(HttpStatusCode.Conflict, retry.StatusCode);
        FastingSessionPayload? current = await client.GetFromJsonAsync<FastingSessionPayload>("/api/v1/fasting/current");
        Assert.NotNull(current);
        Assert.Equal(session.Id.Value, current.Id);
        Assert.Equal(expectedHours, current.PlannedDurationHours);
        Assert.Equal(1, current.DurationRevision);
        Assert.Null(current.EndedAtUtc);

        // Even when a later edit restores the original target, revision zero remains stale.
        string opposite = reduce ? "/api/v1/fasting/current/duration" : "/api/v1/fasting/current/duration/reduce";
        object reverse = reduce ? new ExtendActiveFastingHttpRequest(4) : new ReduceActiveFastingTargetHttpRequest(4);
        using HttpResponseMessage restore = await client.PutAsJsonAsync(
            $"{opposite}?expectedSessionId={session.Id.Value}&expectedDurationRevision=1", reverse);
        Assert.Equal(HttpStatusCode.OK, restore.StatusCode);
        using HttpResponseMessage delayed = await client.PutAsJsonAsync(original, adjustment);
        Assert.Equal(HttpStatusCode.Conflict, delayed.StatusCode);
        current = await client.GetFromJsonAsync<FastingSessionPayload>("/api/v1/fasting/current");
        Assert.NotNull(current);
        Assert.Equal(36, current.PlannedDurationHours);
        Assert.Equal(2, current.DurationRevision);
    }

    [RequiresDockerTheory]
    [InlineData("skip-day")]
    [InlineData("postpone-day")]
    public async Task CyclicRetry_LeavesReplacementUntouchedAsync(string action) {
        User user = await SeedUserAsync();
        DateTime started = DateTime.UtcNow.AddHours(-1);
        var plan = FastingPlan.CreateCyclic(user.Id, 1, 3, 16, 8, started, started);
        var session = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, started, 1, 24);
        await SeedFastingDataAsync(plan, session);
        using HttpClient client = CreateAuthenticatedClient(user);
        string path = $"/api/v1/fasting/current/{action}";
        using HttpResponseMessage missing = await client.PutAsync(path, content: null);
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        string uri = $"{path}?expectedSessionId={session.Id.Value}";
        using HttpResponseMessage first = await client.PutAsync(uri, content: null);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        FastingSessionPayload? replacement = await first.Content.ReadFromJsonAsync<FastingSessionPayload>();
        Assert.NotNull(replacement);
        Assert.NotEqual(session.Id.Value, replacement.Id);
        using HttpResponseMessage retry = await client.PutAsync(uri, content: null);
        Assert.Equal(HttpStatusCode.Conflict, retry.StatusCode);
        FastingSessionPayload? current = await client.GetFromJsonAsync<FastingSessionPayload>("/api/v1/fasting/current");
        Assert.NotNull(current);
        Assert.Equal(replacement.Id, current.Id);
    }

    private HttpClient CreateAuthenticatedClient(User user) {
        HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
        return client;
    }

    private async Task<User> SeedUserAsync() {
        AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using (scope.ConfigureAwait(false)) {
            FoodDiaryDbContext dbContext = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            var user = User.Create($"fasting-api-{Guid.NewGuid():N}@example.com", "hash");
            user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking,
                granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
            dbContext.Users.Add(user);
            await dbContext.SaveChangesAsync().ConfigureAwait(false);
            return user;
        }
    }

    private async Task SeedFastingDataAsync(FastingPlan plan, params FastingOccurrence[] occurrences) {
        AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using (scope.ConfigureAwait(false)) {
            FoodDiaryDbContext dbContext = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            dbContext.FastingPlans.Add(plan);
            dbContext.FastingOccurrences.AddRange(occurrences);
            await dbContext.SaveChangesAsync().ConfigureAwait(false);
        }
    }

    private async Task SeedCheckInsAsync(params FastingCheckIn[] checkIns) {
        AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using (scope.ConfigureAwait(false)) {
            FoodDiaryDbContext dbContext = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            dbContext.FastingCheckIns.AddRange(checkIns);
            await dbContext.SaveChangesAsync().ConfigureAwait(false);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed record FastingOverviewPayload(
        FastingSessionPayload? CurrentSession,
        FastingStatsPayload Stats,
        FastingInsightsPayload Insights,
        PagedPayload<FastingSessionPayload> History);

    [ExcludeFromCodeCoverage]
    private sealed record FastingStatsPayload(
        int TotalCompleted,
        int CurrentStreak,
        double AverageDurationHours,
        double CompletionRateLast30Days,
        double CheckInRateLast30Days,
        DateTime? LastCheckInAtUtc,
        string? TopSymptom);

    [ExcludeFromCodeCoverage]
    private sealed record FastingInsightsPayload(
        IReadOnlyList<FastingMessagePayload> Alerts,
        IReadOnlyList<FastingMessagePayload> Insights);

    [ExcludeFromCodeCoverage]
    private sealed record FastingMessagePayload(
        string Id,
        string TitleKey,
        string BodyKey,
        string Severity,
        IReadOnlyDictionary<string, string>? Parameters);

    [ExcludeFromCodeCoverage]
    private sealed record PagedPayload<T>(
        IReadOnlyList<T> Data,
        int Page,
        int Limit,
        int TotalPages,
        int TotalItems);

    [ExcludeFromCodeCoverage]
    private sealed record FastingSessionPayload(
        Guid Id,
        DateTime StartedAtUtc,
        DateTime? EndedAtUtc,
        int InitialPlannedDurationHours,
        int AddedDurationHours,
        int PlannedDurationHours,
        int DurationRevision,
        string Protocol,
        string PlanType,
        string OccurrenceKind,
        int? CyclicFastDays,
        int? CyclicEatDays,
        int? CyclicEatDayFastHours,
        int? CyclicEatDayEatingWindowHours,
        int? CyclicPhaseDayNumber,
        int? CyclicPhaseDayTotal,
        bool IsCompleted,
        string Status,
        string? Notes,
        DateTime? CheckInAtUtc,
        int? HungerLevel,
        int? EnergyLevel,
        int? MoodLevel,
        IReadOnlyList<string> Symptoms,
        string? CheckInNotes,
        IReadOnlyList<FastingCheckInPayload> CheckIns);

    [ExcludeFromCodeCoverage]
    private sealed record FastingCheckInPayload(
        Guid Id,
        DateTime CheckedInAtUtc,
        int HungerLevel,
        int EnergyLevel,
        int MoodLevel,
        IReadOnlyList<string> Symptoms,
        string? Notes);
}
