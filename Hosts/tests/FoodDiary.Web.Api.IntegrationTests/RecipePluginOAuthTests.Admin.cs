using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePluginOAuthTests {
    private const string AdminCallback = "http://127.0.0.1:38107/callback";
    private const string AccountLookupTool = "find_user_by_email";
    private const string DeactivationTool = "prepare_user_deactivation";
    private static readonly Uri AdminOrigin = new("http://127.0.0.2:38122");

    private static Uri AdminResource => new(Origin, AdminMcpAccess.ResourcePath);

    [RequiresDockerTheory]
    [InlineData(false, "en")]
    [InlineData(true, "ru")]
    public async Task AdminOAuthSeparatesAccountsAudiencesAndScopesAndRechecksTheOperator(bool removeRole, string language) {
        using HttpClient oauth = CreateBrowser(Origin, cookies: false);
        using HttpClient ordinaryBrowser = CreateBrowser(WebOrigin, cookies: true);
        using HttpClient operatorBrowser = CreateBrowser(WebOrigin, cookies: true);

        using HttpResponseMessage challenge = await oauth.PostAsJsonAsync(AdminResource, new { });
        JsonElement metadata = await oauth.GetFromJsonAsync<JsonElement>(AdminMcpAccess.ResourceMetadataPath);
        JsonElement issuer = await oauth.GetFromJsonAsync<JsonElement>("/.well-known/oauth-authorization-server");
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Unauthorized, challenge.StatusCode),
            () => Assert.Contains(AdminMcpAccess.ResourceMetadataPath, challenge.Headers.WwwAuthenticate.ToString(), StringComparison.Ordinal),
            () => Assert.Equal(AdminResource.AbsoluteUri, metadata.GetProperty("resource").GetString()),
            () => Assert.Equal(AdminMcpAccess.Scopes, metadata.GetProperty("scopes_supported").EnumerateArray().Select(scope => scope.GetString()), StringComparer.Ordinal),
            () => Assert.DoesNotContain(issuer.GetProperty("scopes_supported").EnumerateArray(), scope => scope.GetString()?.StartsWith("admin:", StringComparison.Ordinal) is true));

        CookieIdentity target = await CookieAuthenticationScenario.RegisterAsync(factory, ordinaryBrowser);
        await using AsyncServiceScope roleScope = factory.Services.CreateAsyncScope();
        IUserRoleMembershipService roles = roleScope.ServiceProvider.GetRequiredService<IUserRoleMembershipService>();
        var targetId = new UserId(target.Id);
        await roles.EnsureRoleAsync(targetId, RoleNames.Admin);
        await CookieAuthenticationScenario.LoginAsync(ordinaryBrowser, target.Email);
        ordinaryBrowser.DefaultRequestHeaders.AcceptLanguage.ParseAdd("ru");
        (Dictionary<string, string> adminRequest, _) = CreateAuthorization(AdminMcpAccess.ReadUsersScope, AdminMcpAccess.ClientId, AdminCallback);
        adminRequest["resource"] = AdminResource.AbsoluteUri;
        using HttpResponseMessage deniedConsent = await ordinaryBrowser.GetAsync(AuthorizationUrl(adminRequest));
        string deniedPage = await deniedConsent.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, deniedConsent.StatusCode);
        Assert.DoesNotContain("__RequestVerificationToken", deniedPage, StringComparison.Ordinal);

        await roles.RemoveRoleAsync(targetId, RoleNames.Admin);
        await CookieAuthenticationScenario.LoginAsync(ordinaryBrowser, target.Email);
        JsonElement recipeGrant = await ConnectAsync(ordinaryBrowser, oauth, RecipePluginAccess.RecipeScope);
        string recipeToken = recipeGrant.GetProperty("access_token").GetString()!;
        await roles.EnsureRoleAsync(factory.AdminOperator.Id, RoleNames.Admin);
        await CookieAuthenticationScenario.LoginAsync(operatorBrowser, factory.AdminOperator.Email!);
        operatorBrowser.DefaultRequestHeaders.AcceptLanguage.ParseAdd(language);

        JsonElement grant = await ConnectAsync(operatorBrowser, oauth, AdminMcpAccess.ReadUsersScope + " offline_access",
            browserNavigation: true, AdminMcpAccess.ClientId, AdminCallback, AdminResource);
        string access = grant.GetProperty("access_token").GetString()!;
        string refresh = grant.GetProperty("refresh_token").GetString()!;
        using HttpResponseMessage wrongRecipeAudience = await SendMcpAsync(oauth, access, RecipePluginAccess.RecipeTool, RecipeArguments());
        using HttpResponseMessage wrongAdminAudience = await SendMcpAsync(oauth, recipeToken, AccountLookupTool, new { target.Email }, AdminMcpAccess.ResourcePath);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Unauthorized, wrongRecipeAudience.StatusCode),
            () => Assert.Equal(HttpStatusCode.Unauthorized, wrongAdminAudience.StatusCode));

        using HttpRequestMessage list = CreateMcpRequest(access, "tools/list", new { _meta = McpClientMetadata() }, AdminMcpAccess.ResourcePath);
        using HttpResponseMessage listResponse = await oauth.SendAsync(list);
        JsonElement tools = await ReadMcpResultAsync(listResponse);
        Assert.Equal(new[] { AccountLookupTool, "get_admin_operation_status" }, tools.GetProperty("tools").EnumerateArray()
            .Select(tool => tool.GetProperty("name").GetString()).Order(StringComparer.Ordinal), StringComparer.Ordinal);

        using HttpResponseMessage lookup = await SendMcpAsync(oauth, access, AccountLookupTool, new { email = target.Email }, AdminMcpAccess.ResourcePath);
        JsonElement user = (await ReadMcpResultAsync(lookup)).GetProperty("structuredContent");
        using HttpResponseMessage forbidden = await SendMcpAsync(oauth, access, DeactivationTool,
            new { userId = target.Id, reason = "Test" }, AdminMcpAccess.ResourcePath);
        JsonElement outOfScope = await ReadMcpResultAsync(forbidden);
        Assert.Multiple(
            () => Assert.Equal(target.Id, user.GetProperty("userId").GetGuid()),
            () => Assert.Equal(target.Email, user.GetProperty("email").GetString()),
            () => Assert.True(outOfScope.GetProperty("isError").GetBoolean()));

        using HttpResponseMessage refreshed = await RefreshAdminAsync(oauth, refresh);
        JsonElement renewed = await refreshed.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(refreshed.IsSuccessStatusCode, renewed.GetRawText());
        access = renewed.GetProperty("access_token").GetString()!;
        refresh = renewed.GetProperty("refresh_token").GetString()!;

        if (removeRole) {
            await roles.RemoveRoleAsync(factory.AdminOperator.Id, RoleNames.Admin);
        } else {
            using HttpResponseMessage loggedOut = await operatorBrowser.PostAsync("/api/v1/auth/logout", content: null);
            Assert.Equal(HttpStatusCode.NoContent, loggedOut.StatusCode);
        }
        using HttpResponseMessage invalidated = await SendMcpAsync(oauth, access, AccountLookupTool, new { email = target.Email }, AdminMcpAccess.ResourcePath);
        using HttpResponseMessage refreshing = await RefreshAdminAsync(oauth, refresh);
        JsonElement refreshError = await refreshing.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Unauthorized, invalidated.StatusCode),
            () => Assert.Equal(HttpStatusCode.BadRequest, refreshing.StatusCode),
            () => Assert.Equal("invalid_grant", refreshError.GetProperty("error").GetString()));
    }

    internal static async Task<HttpResponseMessage> RefreshAdminAsync(HttpClient oauth, string refreshToken) {
        using var form = new FormUrlEncodedContent(new Dictionary<string, string>(StringComparer.Ordinal) {
            ["client_id"] = AdminMcpAccess.ClientId,
            ["refresh_token"] = refreshToken,
            ["grant_type"] = "refresh_token",
        });
        return await oauth.PostAsync(RecipePluginAccess.TokenPath, form);
    }
}
