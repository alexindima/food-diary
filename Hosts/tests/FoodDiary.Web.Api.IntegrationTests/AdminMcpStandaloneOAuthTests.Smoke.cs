using System.Globalization;
using System.Net;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.RunAdminDashboardSmoke;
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
    [InlineData(HttpStatusCode.OK, true, false, AdminDashboardSmokeOutcome.Succeeded)]
    [InlineData(HttpStatusCode.ServiceUnavailable, true, false, AdminDashboardSmokeOutcome.HttpFailure)]
    [InlineData(HttpStatusCode.OK, false, false, AdminDashboardSmokeOutcome.InvalidResponse)]
    [InlineData(HttpStatusCode.OK, true, true, AdminDashboardSmokeOutcome.NotRun)]
    public async Task ConfiguredDashboardProbeUsesASeparateSessionAndLogsOut(HttpStatusCode dashboardStatus, bool dashboardJson,
        bool cancel, AdminDashboardSmokeOutcome dashboardOutcome) {
        const string cookieName = "fooddiary.browser";
        const string session = "isolated-session";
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
            context.Response.Cookies.Append(cookieName, session, new CookieOptions { Path = "/" });
            return HttpResults.Json(new { user = new { id = user.Id, mustChangePassword = false }, roles = Array.Empty<string>() });
        });
        upstream.MapGet("/api/v1/dashboard", async (HttpContext context) => {
            string date = context.Request.Query["date"].ToString();
            if (context.Request.Cookies[cookieName] is not session || context.Request.Query["trendDays"] != "30" ||
                context.Request.Query["timeZoneOffsetMinutes"] != "0" ||
                !DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _)) {
                return HttpResults.Unauthorized();
            }
            dashboardStarted.SetResult();
            if (cancel) {
                await Task.Delay(Timeout.InfiniteTimeSpan, context.RequestAborted);
            }
            if (dashboardStatus != HttpStatusCode.OK) {
                return HttpResults.StatusCode((int)dashboardStatus);
            }
            return dashboardJson ? HttpResults.Json(new { date = date + "T00:00:00Z", statistics = new { } }) : HttpResults.Content("html", "text/html");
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
                await requestCancellation.CancelAsync();
                await Assert.ThrowsAnyAsync<OperationCanceledException>(() => probe);
            } else {
                AdminDashboardSmokeResult result = await probe;
                Assert.Multiple(
                    () => Assert.True(result.Enabled),
                    () => Assert.Equal(dashboardOutcome == AdminDashboardSmokeOutcome.Succeeded, result.Ready),
                    () => Assert.Equal(AdminDashboardSmokeOutcome.Succeeded, result.Login.Outcome),
                    () => Assert.Equal(dashboardOutcome, result.Dashboard.Outcome),
                    () => Assert.Equal((int)dashboardStatus, result.Dashboard.HttpStatus),
                    () => Assert.Equal(AdminDashboardSmokeOutcome.Succeeded, result.Logout.Outcome),
                    () => Assert.Equal(204, result.Logout.HttpStatus));
            }
            await logoutCompleted.Task.WaitAsync(deadline.Token);
        } finally {
            File.Delete(path);
        }
    }
}
