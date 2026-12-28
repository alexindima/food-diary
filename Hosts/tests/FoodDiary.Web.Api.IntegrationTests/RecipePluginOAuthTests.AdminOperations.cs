using System.Globalization;
using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePluginOAuthTests {
    [RequiresDockerFact]
    public async Task AdminOperationsApplyOnlyAfterBrowserConfirmationAndReplayTheirReceipt() {
        using HttpClient oauth = CreateBrowser(Origin, cookies: false);
        using HttpClient operatorBrowser = CreateBrowser(WebOrigin, cookies: true);
        using HttpClient admin = CreateBrowser(AdminOrigin, cookies: true);
        using HttpClient targetBrowser = CreateBrowser(WebOrigin, cookies: true);
        CookieIdentity target = await CookieAuthenticationScenario.RegisterAsync(factory, targetBrowser);

        await ApiRoleSetup.SetAdminAsync(factory.Services, factory.AdminOperator.Id);
        await CookieAuthenticationScenario.LoginAsync(operatorBrowser, factory.AdminOperator.Email!);
        using HttpResponseMessage start = await operatorBrowser.PostAsync("/api/v1/auth/admin-sso/start", content: null);
        JsonElement handoff = await start.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(start.IsSuccessStatusCode, handoff.GetRawText());
        admin.DefaultRequestHeaders.Add(BrowserSessionCookieService.ClientHeader, "admin");
        using HttpResponseMessage adminLogin = await admin.PostAsJsonAsync("/api/v1/auth/admin-sso/exchange", new {
            code = handoff.GetProperty("code").GetString(),
        });
        Assert.True(adminLogin.IsSuccessStatusCode, await adminLogin.Content.ReadAsStringAsync());
        admin.DefaultRequestHeaders.Remove(BrowserSessionCookieService.ClientHeader);

        string scopes = string.Join(' ', AdminMcpAccess.Scopes);
        JsonElement grant = await ConnectAsync(operatorBrowser, oauth, scopes, browserNavigation: true,
            AdminMcpAccess.ClientId, AdminCallback, AdminResource);
        string token = grant.GetProperty("access_token").GetString()!;
        string premiumPath = $"/api/v1/admin/users/{target.Id:D}/premium-grant";
        var end = new DateTimeOffset(TimeProvider.System.GetUtcNow().UtcDateTime.Date.AddDays(10), TimeSpan.Zero);
        JsonElement premium = await PrepareAsync(oauth, token, "prepare_manual_premium_extension", new {
            userId = target.Id,
            reason = "Support extension",
            endsAt = end.ToString("O", CultureInfo.InvariantCulture),
        });
        Assert.Equal(JsonValueKind.Null, (await admin.GetFromJsonAsync<JsonElement>(premiumPath)).GetProperty("endsAtUtc").ValueKind);
        await ConfirmAsync(admin, premium, replay: true);
        Assert.Equal(end, (await admin.GetFromJsonAsync<JsonElement>(premiumPath)).GetProperty("endsAtUtc").GetDateTimeOffset());

        await CookieAuthenticationScenario.LoginAsync(targetBrowser, target.Email);
        JsonElement deactivation = await PrepareAsync(oauth, token, DeactivationTool, new { userId = target.Id, reason = "Account closure" });
        await CookieAuthenticationScenario.AssertIdentityAsync(targetBrowser, target.Id);
        await ConfirmAsync(admin, deactivation, replay: false);
        await CookieAuthenticationScenario.AssertRejectedSessionAsync(targetBrowser);

        using HttpResponseMessage status = await SendMcpAsync(oauth, token, "get_admin_operation_status",
            new { operationId = deactivation.GetProperty("operationId").GetGuid() }, AdminMcpAccess.ResourcePath);
        Assert.Equal("Applied", (await ReadMcpResultAsync(status)).GetProperty("structuredContent").GetProperty("status").GetString());
    }

    [RequiresDockerFact]
    public async Task AdminPremiumApplyRequiresSeparateConsentAndKeepsAccessAcrossSelfExtensions() {
        using HttpClient oauth = CreateBrowser(Origin, cookies: false);
        using HttpClient browser = CreateBrowser(WebOrigin, cookies: true);
        await ApiRoleSetup.SetAdminAsync(factory.Services, factory.AdminOperator.Id);
        await CookieAuthenticationScenario.LoginAsync(browser, factory.AdminOperator.Email!);
        const string scopes = AdminMcpAccess.ReadUsersScope + " " + AdminMcpAccess.WritePremiumScope + " offline_access";
        JsonElement limited = await ConnectAsync(browser, oauth, scopes, browserNavigation: true,
            AdminMcpAccess.ClientId, AdminCallback, AdminResource);
        JsonElement grant = await ConnectAsync(browser, oauth, scopes + " " + AdminMcpAccess.ApplyPremiumScope, browserNavigation: true,
            AdminMcpAccess.ClientId, AdminCallback, AdminResource);
        string access = grant.GetProperty("access_token").GetString()!;
        string oldAccess = limited.GetProperty("access_token").GetString()!;
        Guid userId = factory.AdminOperator.Id.Value;
        const string apply = "apply_manual_premium_extension";
        var today = new DateTimeOffset(TimeProvider.System.GetUtcNow().UtcDateTime.Date, TimeSpan.Zero);
        foreach (int days in new[] { 30, 31 }) {
            DateTimeOffset end = today.AddDays(days).AddMicroseconds(123);
            string endsAt = end.AddTicks(9).ToString("O", CultureInfo.InvariantCulture);
            JsonElement draft = await PrepareAsync(oauth, access, "prepare_manual_premium_extension", new { userId, endsAt, reason = "Self extension" });
            var args = new { operationId = draft.GetProperty("operationId").GetGuid(), userId, endsAt };
            if (days == 30) {
                using HttpResponseMessage denied = await SendMcpAsync(oauth, oldAccess, apply, args, AdminMcpAccess.ResourcePath);
                Assert.True((await ReadMcpResultAsync(denied)).GetProperty("isError").GetBoolean());
            }

            using HttpResponseMessage response = await SendMcpAsync(oauth, access, apply, args, AdminMcpAccess.ResourcePath);
            JsonElement first = (await ReadMcpResultAsync(response)).GetProperty("structuredContent");
            Assert.Equal("Applied", first.GetProperty("status").GetString());
            Assert.Equal(end, first.GetProperty("premiumEndsAtUtc").GetDateTimeOffset());
            using HttpResponseMessage retry = await SendMcpAsync(oauth, access, apply, args, AdminMcpAccess.ResourcePath);
            JsonElement receipt = (await ReadMcpResultAsync(retry)).GetProperty("structuredContent");
            Assert.Equal(first.GetProperty("appliedAtUtc").GetDateTimeOffset(), receipt.GetProperty("appliedAtUtc").GetDateTimeOffset());
        }

        var lookup = new { email = factory.AdminOperator.Email };
        using HttpResponseMessage old = await SendMcpAsync(oauth, oldAccess, AccountLookupTool, lookup, AdminMcpAccess.ResourcePath);
        Assert.Equal(HttpStatusCode.Unauthorized, old.StatusCode);
        using HttpResponseMessage refresh = await RefreshAdminAsync(oauth, grant.GetProperty("refresh_token").GetString()!);
        refresh.EnsureSuccessStatusCode();
        JsonElement renewed = await refresh.Content.ReadFromJsonAsync<JsonElement>();
        string next = renewed.GetProperty("access_token").GetString()!;
        using HttpResponseMessage status = await SendMcpAsync(oauth, next, AccountLookupTool, lookup, AdminMcpAccess.ResourcePath);
        JsonElement account = (await ReadMcpResultAsync(status)).GetProperty("structuredContent");
        Assert.Equal(today.AddDays(31).AddMicroseconds(123), account.GetProperty("manualPremiumEndsAtUtc").GetDateTimeOffset());

        await ApiRoleSetup.SetAdminAsync(factory.Services, factory.AdminOperator.Id, enabled: false);
        await ApiRoleSetup.SetAdminAsync(factory.Services, factory.AdminOperator.Id);
        using HttpResponseMessage invalid = await SendMcpAsync(oauth, next, AccountLookupTool, lookup, AdminMcpAccess.ResourcePath);
        Assert.Equal(HttpStatusCode.Unauthorized, invalid.StatusCode);
        using HttpResponseMessage rejected = await RefreshAdminAsync(oauth, renewed.GetProperty("refresh_token").GetString()!);
        Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
    }

    private static async Task<JsonElement> PrepareAsync(HttpClient oauth, string token, string tool, object arguments) {
        using HttpResponseMessage response = await SendMcpAsync(oauth, token, tool, arguments, AdminMcpAccess.ResourcePath);
        JsonElement result = await ReadMcpResultAsync(response);
        Assert.True(result.TryGetProperty("structuredContent", out JsonElement pending), result.GetRawText());
        Assert.Equal("Pending", pending.GetProperty("status").GetString());
        return pending;
    }

    private static async Task ConfirmAsync(HttpClient admin, JsonElement operation, bool replay) {
        var link = new Uri(operation.GetProperty("confirmationUrl").GetString()!);
        Assert.Equal(AdminOrigin.GetLeftPart(UriPartial.Authority), link.GetLeftPart(UriPartial.Authority));
        using HttpResponseMessage preview = await admin.GetAsync(link);
        preview.EnsureSuccessStatusCode();
        string token = FormToken().Match(await preview.Content.ReadAsStringAsync()).Groups["token"].Value;
        Assert.NotEmpty(token);

        if (replay) {
            using FormUrlEncodedContent firstForm = ConfirmationForm(token);
            using FormUrlEncodedContent secondForm = ConfirmationForm(token);
            HttpResponseMessage[] replies = await Task.WhenAll(admin.PostAsync(link, firstForm), admin.PostAsync(link, secondForm));
            using HttpResponseMessage first = replies[0];
            using HttpResponseMessage second = replies[1];
            Assert.Equal(HttpStatusCode.SeeOther, first.StatusCode);
            Assert.Equal(HttpStatusCode.SeeOther, second.StatusCode);
        } else {
            using FormUrlEncodedContent form = ConfirmationForm(token);
            using HttpResponseMessage response = await admin.PostAsync(link, form);
            Assert.Equal(HttpStatusCode.SeeOther, response.StatusCode);
        }
    }

    private static FormUrlEncodedContent ConfirmationForm(string token) => new(new Dictionary<string, string>(StringComparer.Ordinal) {
        ["__RequestVerificationToken"] = token,
        ["decision"] = "approve",
    });
}
