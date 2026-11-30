using System.Globalization;
using System.Net;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.RunAdminDashboardSmoke;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using HttpResults = Microsoft.AspNetCore.Http.Results;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class AdminMcpStandaloneOAuthTests {
    [RequiresDockerTheory]
    [InlineData(HttpStatusCode.OK, "valid", false, AdminDashboardSmokeOutcome.Succeeded)]
    [InlineData(HttpStatusCode.ServiceUnavailable, "valid", false, AdminDashboardSmokeOutcome.HttpFailure)]
    [InlineData(HttpStatusCode.OK, "html", false, AdminDashboardSmokeOutcome.InvalidResponse)]
    [InlineData(HttpStatusCode.OK, "malformed", false, AdminDashboardSmokeOutcome.InvalidResponse)]
    [InlineData(HttpStatusCode.OK, "oversized", false, AdminDashboardSmokeOutcome.InvalidResponse)]
    [InlineData(HttpStatusCode.OK, "wrong-date", false, AdminDashboardSmokeOutcome.InvalidResponse)]
    [InlineData(HttpStatusCode.OK, "abort", false, AdminDashboardSmokeOutcome.TransportFailure)]
    [InlineData(HttpStatusCode.OK, "timeout", false, AdminDashboardSmokeOutcome.TimedOut)]
    [InlineData(HttpStatusCode.OK, "no-cookie", false, AdminDashboardSmokeOutcome.NotRun)]
    [InlineData(HttpStatusCode.OK, "valid", true, AdminDashboardSmokeOutcome.NotRun)]
    public async Task ConfiguredDashboardProbeUsesASeparateSessionAndLogsOutWhenItAcquiresACookie(HttpStatusCode dashboardStatus, string dashboardBody,
        bool cancel, AdminDashboardSmokeOutcome dashboardOutcome) {
        const string cookieName = "fooddiary.browser";
        const string session = "isolated-session";
        bool issuesCookie = !string.Equals(dashboardBody, "no-cookie", StringComparison.Ordinal);
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(65));
        using HttpClient browser = CreateClient(WebOrigin, cookies: true);
        CookieIdentity user = await CookieAuthenticationScenario.RegisterAsync(factory, browser);
        var dashboardStarted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var logoutCompleted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        WebApplicationBuilder builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        await using WebApplication upstream = builder.Build();
        upstream.MapPost("/api/v1/auth/login", async (HttpContext context) => {
            using JsonDocument request = await JsonDocument.ParseAsync(context.Request.Body, cancellationToken: context.RequestAborted);
            JsonElement credentials = request.RootElement;
            if (context.Request.Cookies.Count != 0 || context.Request.Headers.XRequestedWith != "XMLHttpRequest" ||
                context.Request.Headers.Origin != $"http://{context.Request.Host}" ||
                !credentials.TryGetProperty("expectedUserId", out JsonElement expectedUserId) || expectedUserId.GetGuid() != user.Id ||
                !string.Equals(user.Email, credentials.GetProperty("email").GetString(), StringComparison.Ordinal) ||
                !string.Equals(CookieAuthenticationScenario.Password, credentials.GetProperty("password").GetString(), StringComparison.Ordinal)) {
                return HttpResults.Unauthorized();
            }
            if (issuesCookie) {
                context.Response.Cookies.Append(cookieName, session, new CookieOptions { Path = "/" });
            }
            string[] roles = string.Equals(dashboardBody, "valid", StringComparison.Ordinal) ? [] : [RoleNames.Premium];
            return HttpResults.Json(new { user = new { id = user.Id, mustChangePassword = false }, roles });
        });
        upstream.MapGet("/api/v1/dashboard", async (HttpContext context) => {
            string date = context.Request.Query["date"].ToString();
            if (context.Request.Cookies[cookieName] is not session || context.Request.Query["trendDays"] != "30" ||
                context.Request.Query["timeZoneOffsetMinutes"] != "0" ||
                !DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out DateOnly requestedDate)) {
                return HttpResults.Unauthorized();
            }
            dashboardStarted.TrySetResult();
            if (cancel || string.Equals(dashboardBody, "timeout", StringComparison.Ordinal)) {
                await Task.Delay(Timeout.InfiniteTimeSpan, context.RequestAborted);
            }
            if (dashboardStatus != HttpStatusCode.OK) {
                return HttpResults.StatusCode((int)dashboardStatus);
            }
            if (string.Equals(dashboardBody, "abort", StringComparison.Ordinal)) {
                context.Abort();
                return HttpResults.Empty;
            }
            return dashboardBody switch {
                "html" => HttpResults.Content("html", "text/html"),
                "malformed" => HttpResults.Content("{", "application/json"),
                "oversized" => HttpResults.Json(new { payload = new string('x', 4 * 1024 * 1024) }),
                "wrong-date" => HttpResults.Json(new { date = requestedDate.AddDays(-1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), statistics = new { } }),
                _ => HttpResults.Json(new { date = date + "T00:00:00Z", statistics = new { } }),
            };
        });
        upstream.MapPost("/api/v1/auth/logout", (HttpContext context) => {
            if (context.Request.Cookies[cookieName] is not session) {
                return HttpResults.Unauthorized();
            }
            logoutCompleted.SetResult();
            return HttpResults.NoContent();
        });
        await upstream.StartAsync(deadline.Token);

        string path = Path.GetTempFileName();
        try {
            if (!OperatingSystem.IsWindows()) {
                File.SetUnixFileMode(path, UnixFileMode.UserRead | UnixFileMode.UserWrite);
            }
            await File.WriteAllTextAsync(path, JsonSerializer.Serialize(new { email = user.Email, password = CookieAuthenticationScenario.Password }), deadline.Token);
            await using WebApplicationFactory<Program> configured = factory.WithWebHostBuilder(host => {
                host.UseSetting("AdminMcp:WebOrigin", upstream.Urls.Single());
                host.UseSetting("AdminMcp:DashboardSmoke:Enabled", "true");
                host.UseSetting("AdminMcp:DashboardSmoke:UserId", user.Id.ToString("D"));
                host.UseSetting("AdminMcp:DashboardSmoke:CredentialsPath", path);
            });
            await using AsyncServiceScope scope = configured.Services.CreateAsyncScope();
            ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
            using var requestCancellation = CancellationTokenSource.CreateLinkedTokenSource(deadline.Token);
            Task<AdminDashboardSmokeResult> probe = sender.Send(new RunAdminDashboardSmokeQuery(), requestCancellation.Token);
            if (cancel) {
                await dashboardStarted.Task.WaitAsync(deadline.Token);
                AdminDashboardSmokeResult concurrent = await sender.Send(new RunAdminDashboardSmokeQuery(), deadline.Token);
                Assert.Equal(AdminDashboardSmokeOutcome.InProgress, concurrent.Login.Outcome);
                await requestCancellation.CancelAsync();
                await Assert.ThrowsAnyAsync<OperationCanceledException>(() => probe);
            } else {
                AdminDashboardSmokeResult result = await probe;
                if (!issuesCookie) {
                    Assert.Multiple(
                        () => Assert.True(result.Enabled),
                        () => Assert.False(result.Ready),
                        () => Assert.Equal(AdminDashboardSmokeOutcome.InvalidResponse, result.Login.Outcome),
                        () => Assert.Equal(200, result.Login.HttpStatus),
                        () => Assert.Equal(AdminDashboardSmokeOutcome.NotRun, result.Dashboard.Outcome),
                        () => Assert.Equal(AdminDashboardSmokeOutcome.NotRun, result.Logout.Outcome));
                    return;
                }
                Assert.Multiple(
                    () => Assert.True(result.Enabled),
                    () => Assert.Equal(dashboardOutcome == AdminDashboardSmokeOutcome.Succeeded, result.Ready),
                    () => Assert.Equal(AdminDashboardSmokeOutcome.Succeeded, result.Login.Outcome),
                    () => Assert.Equal(dashboardOutcome, result.Dashboard.Outcome),
                    () => Assert.Equal(dashboardOutcome is AdminDashboardSmokeOutcome.TransportFailure or AdminDashboardSmokeOutcome.TimedOut
                        ? (int?)null : (int)dashboardStatus, result.Dashboard.HttpStatus),
                    () => Assert.Equal(AdminDashboardSmokeOutcome.Succeeded, result.Logout.Outcome),
                    () => Assert.Equal(204, result.Logout.HttpStatus));
            }
            await logoutCompleted.Task.WaitAsync(deadline.Token);
        } finally {
            File.Delete(path);
        }
    }
}
