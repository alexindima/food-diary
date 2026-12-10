using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using static FoodDiary.Web.Api.IntegrationTests.RecipePluginOAuthTests;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed partial class AdminMcpStandaloneOAuthTests(AdminMcpStandaloneOAuthTests.StandaloneFactory factory)
    : IClassFixture<AdminMcpStandaloneOAuthTests.StandaloneFactory> {
    private const string Callback = "http://127.0.0.1:38107/callback";
    private const string LookupTool = "find_user_by_email";
    private const string ListInboxMessagesTool = "list_inbox_messages";
    private const string GetInboxMessageTool = "get_inbox_message";
    private const string DiscoveryPath = "/.well-known/oauth-authorization-server";
    private const string JwksPath = "/.well-known/jwks";
    private static readonly Uri AdminOrigin = new("https://admin.fooddiary.club/");
    private static readonly Uri WebOrigin = new("https://fooddiary.club/");
    private static readonly Uri Resource = new(AdminOrigin, AdminMcpAccess.ResourcePath);

    [RequiresDockerFact]
    public async Task AdminHostPublishesStandaloneOAuthAndOnlyTheAdminResource() {
        using HttpClient oauth = CreateClient(AdminOrigin, cookies: false);
        using HttpClient web = CreateClient(WebOrigin, cookies: false);
        using HttpResponseMessage challenge = await oauth.PostAsJsonAsync(Resource, new { });
        JsonElement resource = await oauth.GetFromJsonAsync<JsonElement>(AdminMcpAccess.ResourceMetadataPath);
        JsonElement discovery = await oauth.GetFromJsonAsync<JsonElement>(DiscoveryPath);
        JsonElement keySet = await oauth.GetFromJsonAsync<JsonElement>(JwksPath);
        string? authorizationServer = Assert.Single(resource.GetProperty("authorization_servers").EnumerateArray()).GetString();
        string?[] advertisedScopes = [.. discovery.GetProperty("scopes_supported").EnumerateArray().Select(scope => scope.GetString())];
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Unauthorized, challenge.StatusCode),
            () => Assert.Contains(new Uri(AdminOrigin, AdminMcpAccess.ResourceMetadataPath).AbsoluteUri,
                challenge.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal),
            () => Assert.DoesNotContain("invalid_token", challenge.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal),
            () => Assert.Equal(Resource.AbsoluteUri, resource.GetProperty("resource").GetString()),
            () => Assert.Equal(AdminOrigin.AbsoluteUri, authorizationServer),
            () => Assert.Equal(AdminMcpAccess.Scopes, resource.GetProperty("scopes_supported").EnumerateArray().Select(scope => scope.GetString()), StringComparer.Ordinal),
            () => Assert.Equal(AdminOrigin.AbsoluteUri, discovery.GetProperty("issuer").GetString()),
            () => Assert.Equal(new Uri(WebOrigin, RecipePluginAccess.AuthorizationPath).AbsoluteUri, discovery.GetProperty("authorization_endpoint").GetString()),
            () => Assert.Equal(new Uri(AdminOrigin, RecipePluginAccess.TokenPath).AbsoluteUri, discovery.GetProperty("token_endpoint").GetString()),
            () => Assert.Equal(new Uri(AdminOrigin, RecipePluginAccess.RevocationPath).AbsoluteUri, discovery.GetProperty("revocation_endpoint").GetString()),
            () => Assert.Equal(new Uri(AdminOrigin, JwksPath).AbsoluteUri, discovery.GetProperty("jwks_uri").GetString()),
            () => Assert.Contains(keySet.GetProperty("keys").EnumerateArray(), key => key.GetProperty("use").GetString() is "sig" &&
                !string.IsNullOrEmpty(key.GetProperty("kid").GetString())),
            () => Assert.Equal(AdminMcpAccess.Scopes.Order(StringComparer.Ordinal),
                advertisedScopes.Where(scope => scope is not "offline_access").Order(StringComparer.Ordinal), StringComparer.Ordinal));

        using HttpResponseMessage recipeMcp = await oauth.PostAsJsonAsync(RecipePluginAccess.ResourcePath, new { });
        using HttpResponseMessage recipeMetadata = await oauth.GetAsync(RecipePluginAccess.ResourceMetadataPath);
        using HttpResponseMessage discoveryOnMainSite = await web.GetAsync(DiscoveryPath);
        using HttpResponseMessage adminMetadataOnMainSite = await web.GetAsync(AdminMcpAccess.ResourceMetadataPath);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.NotFound, recipeMcp.StatusCode),
            () => Assert.Equal(HttpStatusCode.NotFound, recipeMetadata.StatusCode),
            () => Assert.Equal(HttpStatusCode.NotFound, discoveryOnMainSite.StatusCode),
            () => Assert.Equal(HttpStatusCode.NotFound, adminMetadataOnMainSite.StatusCode));
    }

    [RequiresDockerFact]
    public async Task MainSiteConsentIssuesAdminTokensForTheConfiguredOperatorOnly() {
        using HttpClient otherAdmin = CreateClient(WebOrigin, cookies: true);
        using HttpClient operatorBrowser = CreateClient(WebOrigin, cookies: true);
        using HttpClient oauth = CreateClient(AdminOrigin, cookies: false);
        CookieIdentity target = await CookieAuthenticationScenario.RegisterAsync(factory, otherAdmin);
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        IUserRoleMembershipService roles = scope.ServiceProvider.GetRequiredService<IUserRoleMembershipService>();
        await roles.EnsureRoleAsync(new UserId(target.Id), RoleNames.Admin);
        await CookieAuthenticationScenario.LoginAsync(otherAdmin, target.Email);

        string scopes = string.Join(' ', AdminMcpAccess.Scopes.Append("offline_access"));
        (Dictionary<string, string> parameters, _) = CreateAuthorization(scopes, AdminMcpAccess.ClientId, Callback);
        parameters["resource"] = Resource.AbsoluteUri;
        using HttpResponseMessage denied = await otherAdmin.GetAsync(AuthorizationUrl(parameters));
        Assert.Equal(HttpStatusCode.OK, denied.StatusCode);
        Assert.DoesNotContain("__RequestVerificationToken", await denied.Content.ReadAsStringAsync(), StringComparison.Ordinal);

        await roles.EnsureRoleAsync(factory.Operator.Id, RoleNames.Admin);
        await CookieAuthenticationScenario.LoginAsync(operatorBrowser, factory.Operator.Email!);
        JsonElement grant = await ConnectAsync(operatorBrowser, oauth, scopes, browserNavigation: true, AdminMcpAccess.ClientId, Callback, Resource);
        string access = grant.GetProperty("access_token").GetString()!;

        using HttpRequestMessage list = CreateMcpRequest(access, "tools/list", new { _meta = McpClientMetadata() }, AdminMcpAccess.ResourcePath);
        using HttpResponseMessage listResponse = await oauth.SendAsync(list);
        JsonElement tools = await ReadMcpResultAsync(listResponse);
        Assert.Equal(new[] {
                DiaryFeedbackTool, LookupTool, "get_account_support_summary", "get_admin_operation_status", GetInboxMessageTool, "get_production_audit_status",
                "get_qa_account_operation_status", "get_registration_conversion", "get_registration_stats", ListInboxMessagesTool, "prepare_manual_premium_extension",
                "prepare_qa_account_creation", "prepare_user_deactivation", "run_dashboard_smoke_check",
            },
            tools.GetProperty("tools").EnumerateArray().Select(tool => tool.GetProperty("name").GetString()).Order(StringComparer.Ordinal), StringComparer.Ordinal);

        using HttpResponseMessage lookup = await SendMcpAsync(oauth, access, LookupTool, new { email = target.Email }, AdminMcpAccess.ResourcePath);
        JsonElement user = (await ReadMcpResultAsync(lookup)).GetProperty("structuredContent");
        using HttpResponseMessage wrongHost = await SendMcpAsync(operatorBrowser, access, LookupTool, new { email = target.Email }, AdminMcpAccess.ResourcePath);
        using HttpResponseMessage recipeTool = await SendMcpAsync(oauth, access, RecipePluginAccess.RecipeTool, new { }, AdminMcpAccess.ResourcePath);
        JsonElement rejectedTool = await ReadMcpResultAsync(recipeTool);
        Assert.Multiple(
            () => Assert.Equal(target.Id, user.GetProperty("userId").GetGuid()),
            () => Assert.Equal(target.Email, user.GetProperty("email").GetString()),
            () => Assert.Equal(HttpStatusCode.NotFound, wrongHost.StatusCode),
            () => Assert.True(rejectedTool.GetProperty("isError").GetBoolean()));

        await CheckExpandedReadToolsAsync(oauth, access, target);
        JsonElement limited = await ConnectAsync(operatorBrowser, oauth, AdminMcpAccess.ReadUsersScope,
            browserNavigation: true, AdminMcpAccess.ClientId, Callback, Resource);
        string limitedAccess = limited.GetProperty("access_token").GetString()!;
        using HttpRequestMessage limitedList = CreateMcpRequest(limitedAccess, "tools/list", new { _meta = McpClientMetadata() }, AdminMcpAccess.ResourcePath);
        using HttpResponseMessage limitedListResponse = await oauth.SendAsync(limitedList);
        JsonElement limitedTools = await ReadMcpResultAsync(limitedListResponse);
        Assert.DoesNotContain(limitedTools.GetProperty("tools").EnumerateArray(),
            tool => string.Equals(tool.GetProperty("name").GetString(), "get_registration_conversion", StringComparison.Ordinal));
        Assert.DoesNotContain(limitedTools.GetProperty("tools").EnumerateArray(),
            tool => string.Equals(tool.GetProperty("name").GetString(), DiaryFeedbackTool, StringComparison.Ordinal));
        await AssertMissingToolResultAsync(oauth, limitedAccess, DiaryFeedbackTool, new { email = target.Email },
            "This operation needs additional FoodDiary permission.");
        await AssertMissingToolResultAsync(oauth, limitedAccess, ListInboxMessagesTool, new { },
            "This operation needs additional FoodDiary permission.");
        await AssertMissingToolResultAsync(oauth, limitedAccess, GetInboxMessageTool, new { messageId = Guid.NewGuid() },
            "This operation needs additional FoodDiary permission.");
        using HttpResponseMessage limitedReport = await SendMcpAsync(oauth, limitedAccess, "get_registration_conversion", new { }, AdminMcpAccess.ResourcePath);
        Assert.True((await ReadMcpResultAsync(limitedReport)).GetProperty("isError").GetBoolean());

        using HttpResponseMessage refresh = await RefreshAdminAsync(oauth, grant.GetProperty("refresh_token").GetString()!);
        Assert.Equal(HttpStatusCode.OK, refresh.StatusCode);
        JsonElement refreshed = await refresh.Content.ReadFromJsonAsync<JsonElement>();
        await roles.RemoveRoleAsync(factory.Operator.Id, RoleNames.Admin);
        using HttpResponseMessage lostAccess = await SendMcpAsync(oauth, refreshed.GetProperty("access_token").GetString()!, LookupTool,
            new { email = target.Email }, AdminMcpAccess.ResourcePath);
        using HttpResponseMessage lostRefresh = await RefreshAdminAsync(oauth, refreshed.GetProperty("refresh_token").GetString()!);
        JsonElement refreshError = await lostRefresh.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Unauthorized, lostAccess.StatusCode),
            () => Assert.Contains("invalid_token", lostAccess.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal),
            () => Assert.Contains("Reconnect fooddiary-admin in Codex.", lostAccess.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal),
            () => Assert.Equal(HttpStatusCode.BadRequest, lostRefresh.StatusCode),
            () => Assert.Equal("invalid_grant", refreshError.GetProperty("error").GetString()),
            () => Assert.Contains("reconnect fooddiary-admin in Codex", refreshError.GetProperty("error_description").GetString(), StringComparison.Ordinal));
    }

    private static async Task CheckExpandedReadToolsAsync(HttpClient oauth, string access, CookieIdentity target) {
        using HttpResponseMessage supportResponse = await SendMcpAsync(oauth, access, "get_account_support_summary",
            new { email = target.Email }, AdminMcpAccess.ResourcePath);
        JsonElement support = (await ReadMcpResultAsync(supportResponse)).GetProperty("structuredContent");
        using HttpResponseMessage statsResponse = await SendMcpAsync(oauth, access, "get_registration_stats",
            new { from = "2025-01-01", to = "2025-01-01", timeZoneId = "Asia/Tbilisi" }, AdminMcpAccess.ResourcePath);
        JsonElement stats = (await ReadMcpResultAsync(statsResponse)).GetProperty("structuredContent");
        using HttpResponseMessage conversionResponse = await SendMcpAsync(oauth, access, "get_registration_conversion",
            new { from = "2025-01-01", to = "2025-01-01", timeZoneId = "Asia/Tbilisi", registeredBeforeUtc = "2025-01-01T09:00:00Z" },
            AdminMcpAccess.ResourcePath);
        JsonElement conversion = (await ReadMcpResultAsync(conversionResponse)).GetProperty("structuredContent");
        using HttpResponseMessage smokeResponse = await SendMcpAsync(oauth, access, "run_dashboard_smoke_check",
            new { }, AdminMcpAccess.ResourcePath);
        JsonElement smoke = (await ReadMcpResultAsync(smokeResponse)).GetProperty("structuredContent");
        using HttpResponseMessage auditResponse = await SendMcpAsync(oauth, access, "get_production_audit_status",
            new { }, AdminMcpAccess.ResourcePath);
        JsonElement audit = (await ReadMcpResultAsync(auditResponse)).GetProperty("structuredContent");
        Assert.Multiple(
            () => Assert.Equal(target.Id, support.GetProperty("userId").GetGuid()),
            () => Assert.True(support.GetProperty("isActive").GetBoolean()),
            () => Assert.False(support.GetProperty("isPremium").GetBoolean()),
            () => Assert.False(support.TryGetProperty("externalCustomerId", out _)),
            () => Assert.Equal("Asia/Tbilisi", stats.GetProperty("timeZoneId").GetString()),
            () => Assert.Equal(new DateTimeOffset(2024, 12, 31, 20, 0, 0, TimeSpan.Zero), stats.GetProperty("fromUtc").GetDateTimeOffset()),
            () => Assert.Equal(new DateTimeOffset(2025, 1, 1, 20, 0, 0, TimeSpan.Zero), stats.GetProperty("toUtcExclusive").GetDateTimeOffset()),
            () => Assert.Equal(stats.GetProperty("fromUtc").GetDateTimeOffset(), conversion.GetProperty("fromUtc").GetDateTimeOffset()),
            () => Assert.Equal(new DateTimeOffset(2025, 1, 1, 9, 0, 0, TimeSpan.Zero), conversion.GetProperty("toUtcExclusive").GetDateTimeOffset()),
            () => Assert.Equal(stats.GetProperty("registrationCount").GetInt32(), conversion.GetProperty("registrationCount").GetInt32()),
            () => Assert.Equal(0, conversion.GetProperty("payingUserCount").GetInt32()),
            () => Assert.Equal(JsonValueKind.Null, conversion.GetProperty("paidConversionRate").ValueKind),
            () => Assert.False(smoke.GetProperty("enabled").GetBoolean()),
            () => Assert.False(audit.GetProperty("isConfigured").GetBoolean()),
            () => Assert.Equal(JsonValueKind.Null, audit.GetProperty("status").ValueKind));

        await AssertMissingToolResultAsync(oauth, access, "get_account_support_summary",
            new { email = "missing-support-account@example.test" }, "User was not found.");
        var missing = new { operationId = Guid.NewGuid() };
        await AssertMissingToolResultAsync(oauth, access, "get_admin_operation_status", missing, "The operation was not found.");
        await AssertMissingToolResultAsync(oauth, access, "get_qa_account_operation_status", missing, "The operation was not found.");
    }

    private static async Task AssertMissingToolResultAsync(HttpClient oauth, string access, string tool, object arguments, string message) {
        using HttpResponseMessage response = await SendMcpAsync(oauth, access, tool, arguments, AdminMcpAccess.ResourcePath);
        JsonElement result = await ReadMcpResultAsync(response);
        JsonElement content = Assert.Single(result.GetProperty("content").EnumerateArray());
        Assert.Multiple(
            () => Assert.True(result.GetProperty("isError").GetBoolean()),
            () => Assert.Equal(message, content.GetProperty("text").GetString()));
    }

    private HttpClient CreateClient(Uri origin, bool cookies) => factory.CreateClient(new WebApplicationFactoryClientOptions {
        AllowAutoRedirect = false,
        HandleCookies = cookies,
        BaseAddress = origin,
    });

    [ExcludeFromCodeCoverage]
    public sealed class StandaloneFactory : PostgresApiWebApplicationFactory {
        public User Operator { get; } = User.Create("standalone-mcp-operator@example.com", new TestPasswordHasher().Hash(CookieAuthenticationScenario.Password));

        protected override async Task PrepareDatabaseAsync(string connectionString) {
            DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>().UseNpgsql(connectionString).Options;
            await using var context = new FoodDiaryDbContext(options);
            await context.Database.MigrateAsync();
            Operator.SetEmailConfirmed(isConfirmed: true);
            context.Set<User>().Add(Operator);
            await context.SaveChangesAsync();
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder) {
            base.ConfigureWebHost(builder);
            builder.UseSetting("AllowedHosts", $"{WebOrigin.Host};{AdminOrigin.Host}");
            builder.UseSetting("RecipePlugin:Enabled", "false");
            builder.UseSetting("AdminMcp:Enabled", "true");
            builder.UseSetting("AdminMcp:Issuer", AdminOrigin.AbsoluteUri);
            builder.UseSetting("AdminMcp:WebOrigin", WebOrigin.AbsoluteUri);
            builder.UseSetting("AdminMcp:AdminOrigin", AdminOrigin.AbsoluteUri);
            builder.UseSetting("AdminMcp:OperatorUserId", Operator.Id.Value.ToString("D"));
            builder.UseSetting("AdminMcp:RedirectUri", Callback);
            builder.UseSetting("AdminBugTriage:BaseUrl", string.Empty);
            builder.UseSetting("AdminBugTriage:ReadApiKey", string.Empty);
        }
    }
}
