using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePluginOAuthTests {
    private const string PrepareQaTool = "prepare_qa_account_creation";
    private const string GetQaStatusTool = "get_qa_account_operation_status";

    [RequiresDockerFact]
    public async Task QaAccountCreationWaitsForApprovalAndReplaysTheCreatedAccount() {
        using HttpClient oauth = CreateBrowser(Origin, cookies: false);
        using HttpClient operatorBrowser = CreateBrowser(WebOrigin, cookies: true);
        using HttpClient admin = CreateBrowser(AdminOrigin, cookies: true);
        await using (AsyncServiceScope scope = factory.Services.CreateAsyncScope()) {
            IUserRoleMembershipService roles = scope.ServiceProvider.GetRequiredService<IUserRoleMembershipService>();
            await roles.EnsureRoleAsync(factory.AdminOperator.Id, RoleNames.Admin);
        }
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

        const string scopes = AdminMcpAccess.CreateQaAccountScope + " " + AdminMcpAccess.ReadUsersScope;
        JsonElement grant = await ConnectAsync(operatorBrowser, oauth, scopes, browserNavigation: true,
            AdminMcpAccess.ClientId, AdminCallback, AdminResource);
        string token = grant.GetProperty("access_token").GetString()!;
        JsonElement[] drafts = await Task.WhenAll(PrepareAsync(oauth, token, PrepareQaTool, new { }), PrepareAsync(oauth, token, PrepareQaTool, new { }));
        JsonElement pending = drafts[0];
        Guid operationId = pending.GetProperty("operationId").GetGuid();
        string email = pending.GetProperty("email").GetString()!;
        Assert.Multiple(
            () => Assert.Equal(operationId, drafts[1].GetProperty("operationId").GetGuid()),
            () => Assert.Equal(JsonValueKind.Null, pending.GetProperty("userId").ValueKind),
            () => Assert.EndsWith("@example.invalid", email, StringComparison.Ordinal));
        using HttpResponseMessage lookupBefore = await SendMcpAsync(oauth, token, AccountLookupTool, new { email }, AdminMcpAccess.ResourcePath);
        Assert.True((await ReadMcpResultAsync(lookupBefore)).GetProperty("isError").GetBoolean());

        admin.DefaultRequestHeaders.Remove("X-Requested-With");
        await ConfirmAsync(admin, pending, replay: true);
        admin.DefaultRequestHeaders.Add("X-Requested-With", "XMLHttpRequest");
        using HttpResponseMessage status = await SendMcpAsync(oauth, token, GetQaStatusTool, new { operationId }, AdminMcpAccess.ResourcePath);
        JsonElement applied = (await ReadMcpResultAsync(status)).GetProperty("structuredContent");
        var confirmationUrl = new Uri(pending.GetProperty("confirmationUrl").GetString()!);
        Guid userId = applied.GetProperty("userId").GetGuid();
        string receipt = await admin.GetStringAsync(confirmationUrl);
        JsonElement account = await admin.GetFromJsonAsync<JsonElement>($"/api/v1/admin/users/{userId:D}");
        Assert.Multiple(
            () => Assert.Equal("Applied", applied.GetProperty("status").GetString()),
            () => Assert.DoesNotContain("password", applied.GetRawText(), StringComparison.OrdinalIgnoreCase),
            () => Assert.Contains($"href=\"/users/{userId:D}\"", receipt, StringComparison.Ordinal),
            () => Assert.DoesNotContain("<form", receipt, StringComparison.Ordinal),
            () => Assert.True(account.GetProperty("isEmailConfirmed").GetBoolean()),
            () => Assert.Empty(account.GetProperty("roles").EnumerateArray()));

        await CompleteQaAccountOnboardingAsync(admin, userId, email);

        JsonElement next = await PrepareAsync(oauth, token, PrepareQaTool, new { });
        Assert.Multiple(
            () => Assert.NotEqual(operationId, next.GetProperty("operationId").GetGuid()),
            () => Assert.NotEqual(email, next.GetProperty("email").GetString(), StringComparer.Ordinal));
    }

    private async Task CompleteQaAccountOnboardingAsync(HttpClient admin, Guid userId, string email) {
        const string temporary = CookieAuthenticationScenario.Password;
        const string replacement = "ReplacementQaPassword456!";
        using HttpResponseMessage assigned = await admin.PatchAsJsonAsync($"/api/v1/admin/users/{userId:D}/password", new { newPassword = temporary });
        Assert.Equal(HttpStatusCode.NoContent, assigned.StatusCode);
        using HttpClient qaBrowser = CreateBrowser(WebOrigin, cookies: true);
        using HttpResponseMessage firstSignIn = await qaBrowser.PostAsJsonAsync("/api/v1/auth/login", new LoginHttpRequest(email, temporary));
        Assert.Equal(HttpStatusCode.OK, firstSignIn.StatusCode);
        JsonElement session = await firstSignIn.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(session.GetProperty("user").GetProperty("mustChangePassword").GetBoolean());
        using HttpResponseMessage changed = await qaBrowser.PatchAsJsonAsync("/api/v1/users/password", new { currentPassword = temporary, newPassword = replacement });
        Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
        using HttpClient returningBrowser = CreateBrowser(WebOrigin, cookies: true);
        await CookieAuthenticationScenario.LoginAsync(returningBrowser, email, replacement);
        await CookieAuthenticationScenario.AssertIdentityAsync(returningBrowser, userId);
    }
}
