using System.Diagnostics;
using System.Globalization;
using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Admin.Application.Common;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Admin.Infrastructure.Integrations;

public sealed class AdminDashboardSmokeProbe(Uri origin, Guid userId, string email, string password, TimeProvider clock)
    : IAdminDashboardSmokeProbe, IDisposable {
    private const string LoginPath = "/api/v1/auth/login";
    private const string LogoutPath = "/api/v1/auth/logout";
    private const int MaxResponseBytes = 4 * 1024 * 1024;
    private static readonly TimeSpan LoginTimeout = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan DashboardTimeout = TimeSpan.FromSeconds(25);
    private static readonly TimeSpan LogoutTimeout = TimeSpan.FromSeconds(5);

    private readonly SemaphoreSlim _running = new(1, 1);

    public Guid UserId => userId;

    public async Task<AdminDashboardSmokeResult> RunAsync(CancellationToken cancellationToken) {
        if (!await _running.WaitAsync(0, cancellationToken)) {
            return AdminDashboardSmokeResult.NotRun(enabled: true, AdminDashboardSmokeOutcome.InProgress);
        }

        try {
            return await RunProbeAsync(cancellationToken);
        } finally {
            _running.Release();
        }
    }

    private async Task<AdminDashboardSmokeResult> RunProbeAsync(CancellationToken cancellationToken) {
        var cookies = new CookieContainer();
        using var client = new HttpClient(new SocketsHttpHandler {
            AllowAutoRedirect = false,
            UseProxy = false,
            CookieContainer = cookies,
            MaxResponseHeadersLength = 16,
        }) { BaseAddress = origin, Timeout = Timeout.InfiniteTimeSpan };
        client.DefaultRequestHeaders.Add("X-Requested-With", "XMLHttpRequest");
        client.DefaultRequestHeaders.Add("Origin", origin.GetLeftPart(UriPartial.Authority));

        var login = new AdminDashboardSmokeStep(AdminDashboardSmokeOutcome.NotRun);
        var dashboard = new AdminDashboardSmokeStep(AdminDashboardSmokeOutcome.NotRun);
        var logout = new AdminDashboardSmokeStep(AdminDashboardSmokeOutcome.NotRun);
        try {
            using var loginRequest = new HttpRequestMessage(HttpMethod.Post, LoginPath) {
                Content = JsonContent.Create(new { email, password, expectedUserId = userId }),
            };
            login = await CallAsync(client, loginRequest, HttpStatusCode.OK, LoginTimeout, IsExpectedUser, cancellationToken);
            if (login.Outcome == AdminDashboardSmokeOutcome.Succeeded) {
                if (HasBrowserCookie()) {
                    var date = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
                    string path = string.Create(CultureInfo.InvariantCulture, $"/api/v1/dashboard?date={date:yyyy-MM-dd}&timeZoneOffsetMinutes=0&trendDays=30");
                    using var dashboardRequest = new HttpRequestMessage(HttpMethod.Get, path);
                    dashboard = await CallAsync(client, dashboardRequest, HttpStatusCode.OK, DashboardTimeout,
                        body => IsDashboard(body, date), cancellationToken);
                } else {
                    login = login with { Outcome = AdminDashboardSmokeOutcome.InvalidResponse };
                }
            }
        } finally {
            if (HasBrowserCookie()) {
                using var logoutRequest = new HttpRequestMessage(HttpMethod.Post, LogoutPath) { Content = JsonContent.Create(new { }) };
                logout = await CallAsync(client, logoutRequest, HttpStatusCode.NoContent, LogoutTimeout,
                    validateBody: null, cancellationToken: CancellationToken.None);
            }
        }

        cancellationToken.ThrowIfCancellationRequested();
        return new AdminDashboardSmokeResult(Enabled: true, login, dashboard, logout);

        bool HasBrowserCookie() {
            string name = string.Equals(origin.Scheme, Uri.UriSchemeHttps, StringComparison.Ordinal) ? "__Host-fooddiary.browser" : "fooddiary.browser";
            return !string.IsNullOrEmpty(cookies.GetCookies(new Uri(origin, LogoutPath))[name]?.Value);
        }
    }

    private bool IsExpectedUser(JsonElement body) =>
        body.ValueKind == JsonValueKind.Object && body.TryGetProperty("user", out JsonElement user) &&
        user.ValueKind == JsonValueKind.Object && user.TryGetProperty("id", out JsonElement id) &&
        id.ValueKind == JsonValueKind.String && id.TryGetGuid(out Guid actual) && actual == userId &&
        user.TryGetProperty("mustChangePassword", out JsonElement mustChangePassword) && mustChangePassword.ValueKind == JsonValueKind.False &&
        body.TryGetProperty("roles", out JsonElement roles) && roles.ValueKind == JsonValueKind.Array &&
        roles.EnumerateArray().All(role => role.ValueKind == JsonValueKind.String && role.ValueEquals(RoleNames.Premium));

    private static bool IsDashboard(JsonElement body, DateOnly expectedDate) =>
        body.ValueKind == JsonValueKind.Object && body.TryGetProperty("date", out JsonElement date) &&
        date.ValueKind == JsonValueKind.String && date.TryGetDateTime(out DateTime day) && DateOnly.FromDateTime(day) == expectedDate &&
        body.TryGetProperty("statistics", out JsonElement statistics) && statistics.ValueKind == JsonValueKind.Object;

    private static async Task<AdminDashboardSmokeStep> CallAsync(HttpClient client, HttpRequestMessage request,
        HttpStatusCode expectedStatus, TimeSpan timeout, Func<JsonElement, bool>? validateBody, CancellationToken cancellationToken) {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(timeout);
        long started = Stopwatch.GetTimestamp();
        int? status = null;
        try {
            using HttpResponseMessage response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, deadline.Token);
            status = (int)response.StatusCode;
            if (response.StatusCode != expectedStatus) {
                return Finish(AdminDashboardSmokeOutcome.HttpFailure);
            }
            if (validateBody is not null) {
                if (!string.Equals(response.Content.Headers.ContentType?.MediaType, "application/json", StringComparison.OrdinalIgnoreCase)) {
                    return Finish(AdminDashboardSmokeOutcome.InvalidResponse);
                }
                await response.Content.LoadIntoBufferAsync(MaxResponseBytes, deadline.Token);
                await using Stream body = await response.Content.ReadAsStreamAsync(deadline.Token);
                using JsonDocument json = await JsonDocument.ParseAsync(body, cancellationToken: deadline.Token);
                if (!validateBody(json.RootElement)) {
                    return Finish(AdminDashboardSmokeOutcome.InvalidResponse);
                }
            }
            return Finish(AdminDashboardSmokeOutcome.Succeeded);
        } catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) {
            return Finish(AdminDashboardSmokeOutcome.TimedOut);
        } catch (HttpRequestException exception) when (exception.HttpRequestError == HttpRequestError.ConfigurationLimitExceeded) {
            return Finish(AdminDashboardSmokeOutcome.InvalidResponse);
        } catch (Exception exception) when (exception is HttpRequestException or IOException) {
            return Finish(AdminDashboardSmokeOutcome.TransportFailure);
        } catch (JsonException) {
            return Finish(AdminDashboardSmokeOutcome.InvalidResponse);
        }

        AdminDashboardSmokeStep Finish(AdminDashboardSmokeOutcome outcome) =>
            new(outcome, status, (long)Stopwatch.GetElapsedTime(started).TotalMilliseconds);
    }

    public void Dispose() => _running.Dispose();
}
