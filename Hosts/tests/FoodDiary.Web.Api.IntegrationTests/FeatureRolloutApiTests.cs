using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Admin.Presentation.Responses;
using FoodDiary.Modules.FeatureRollouts.Contracts.Models;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.ApplicationParts;
using Microsoft.Extensions.DependencyInjection;
using static FoodDiary.Web.Api.IntegrationTests.FeatureRolloutProbeController;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class FeatureRolloutApiTests(FeatureRolloutApiTests.Factory factory) : IClassFixture<FeatureRolloutApiTests.Factory> {
    private const string Catalog = "/api/v1/admin/features";
    private const string Mode = Catalog + "/" + Key;
    private const string Visibility = "/api/v1/features";
    private const string Probe = "/api/v1/test-feature";
    private const string AssistantKey = "nutrition-assistant";
    private const string Assistant = "/api/v1/" + AssistantKey;

    [RequiresDockerFact]
    public async Task NutritionAssistant_UsesTheRegisteredAudienceAndRevokesAnOpenSession() {
        using HttpClient administrator = CookieAuthenticationScenario.CreateBrowser(factory);
        using HttpClient participant = CookieAuthenticationScenario.CreateBrowser(factory);
        using HttpClient ordinary = CookieAuthenticationScenario.CreateBrowser(factory);
        await CookieAuthenticationScenario.CreateAdministratorAsync(factory, administrator);
        CookieIdentity target = await CookieAuthenticationScenario.RegisterAsync(factory, participant);
        await CookieAuthenticationScenario.RegisterAsync(factory, ordinary);
        JsonElement originalSession = await RestoreAsync(participant);
        JsonElement registry = await administrator.GetFromJsonAsync<JsonElement>(Catalog);
        JsonElement feature = Assert.Single(registry.EnumerateArray(), entry => entry["key"].ValueEquals(AssistantKey));
        Assert.Multiple(
            () => Assert.Equal("Off", feature["mode"].GetString()),
            () => Assert.Equal("AI nutrition assistant", feature["nameEn"].GetString()),
            () => Assert.Equal("ИИ-помощник по питанию", feature["nameRu"].GetString()));

        string membership = TesterPath(target.Id);
        await SetTesterAsync(administrator, membership, isTester: true);
        await AssertAssistantAccessAsync(participant, allowed: false);
        await SetAssistantModeAsync(administrator, "Testers");
        await AssertAssistantAccessAsync(participant, allowed: true);
        await AssertAssistantAccessAsync(ordinary, allowed: false);
        await AssertAssistantAccessAsync(administrator, allowed: false);

        await SetTesterAsync(administrator, membership, isTester: false);
        await AssertAssistantAccessAsync(participant, allowed: false);
        using HttpResponseMessage send = await participant.PostAsJsonAsync(Assistant + "/messages",
            new { operationId = Guid.NewGuid(), revision = 0, text = "Lunch?" });
        Assert.Equal(HttpStatusCode.Forbidden, send.StatusCode);
        await AssertUnchangedSessionAsync(participant, originalSession);

        await SetAssistantModeAsync(administrator, "Everyone");
        DateTimeOffset now = factory.Services.GetRequiredService<TimeProvider>().GetUtcNow();
        await ApiRoleSetup.GrantPremiumAsync(factory.Services, new UserId(target.Id), now.AddDays(1).UtcDateTime);
        await CookieAuthenticationScenario.LoginAsync(participant, target.Email);
        await participant.GrantHealthTrackingConsentAsync();
        using HttpResponseMessage ai = await participant.PutAsJsonAsync("/api/v1/users/privacy", new {
            Purpose = PrivacyConsentPurpose.AiProcessing,
            Granted = true,
            NoticeVersion = PrivacyNoticeVersions.Current,
        });
        Assert.Equal(HttpStatusCode.NoContent, ai.StatusCode);
        await AssertAssistantAccessAsync(participant, allowed: true, canChat: true);
        using HttpResponseMessage consent = await participant.PostAsJsonAsync(Assistant + "/settings", new {
            revision = 0,
            accepted = true,
            language = "en",
            initiativeMode = "off",
            noticeVersion = "nutrition-assistant-v2",
        });
        Assert.Equal(HttpStatusCode.OK, consent.StatusCode);
        await AssertAssistantAccessAsync(participant, allowed: true, canChat: true, accepted: true);
        await AssertAssistantAccessAsync(ordinary, allowed: true);
        await SetAssistantModeAsync(administrator, "Off");
        await AssertAssistantAccessAsync(participant, allowed: false);
        await AssertAssistantAccessAsync(ordinary, allowed: false);
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.FeatureRollouts.Application.Commands.SetAdminTester.SetAdminTesterCommand")]
    [WriteGuarantee("FoodDiary.Modules.FeatureRollouts.Application.Commands.SetFeatureMode.SetFeatureModeCommand")]
    public async Task Rollout_EnforcesEachModeOnDirectRequestsAndRevokesAccessWithinTheSameSession() {
        using HttpClient administrator = CookieAuthenticationScenario.CreateBrowser(factory);
        using HttpClient participant = CookieAuthenticationScenario.CreateBrowser(factory);
        using HttpClient ordinary = CookieAuthenticationScenario.CreateBrowser(factory);
        using HttpClient anonymous = factory.CreateClient();
        CookieIdentity actor = await CookieAuthenticationScenario.CreateAdministratorAsync(factory, administrator);
        CookieIdentity target = await CookieAuthenticationScenario.RegisterAsync(factory, participant);
        await CookieAuthenticationScenario.RegisterAsync(factory, ordinary);
        JsonElement originalSession = await RestoreAsync(participant);
        string membership = TesterPath(target.Id);

        await AssertModeAsync(administrator, "Off", ready: false);
        Assert.False(await IsTesterAsync(administrator, membership));
        await SetTesterAsync(administrator, membership, isTester: true);
        await SetTesterAsync(administrator, membership, isTester: true);
        await AssertAccessAsync(participant, allowed: false);
        await AssertAccessAsync(administrator, allowed: false);
        await AssertUnchangedSessionAsync(participant, originalSession);

        await SetModeAsync(administrator, "Testers", ready: false);
        await AssertAccessAsync(participant, allowed: true);
        await AssertAccessAsync(ordinary, allowed: false);
        await AssertAccessAsync(administrator, allowed: false);

        await SetTesterAsync(administrator, membership, isTester: false);
        await AssertAccessAsync(participant, allowed: false);
        await AssertUnchangedSessionAsync(participant, originalSession);
        await SetTesterAsync(administrator, membership, isTester: true);
        await AssertAccessAsync(participant, allowed: true);

        await SetModeAsync(administrator, "Everyone", ready: true);
        await SetModeAsync(administrator, "Everyone", ready: true);
        await AssertAccessAsync(ordinary, allowed: true);
        await AssertAccessAsync(administrator, allowed: true);
        await AssertAccessAsync(participant, allowed: true);
        using HttpResponseMessage guestCatalog = await anonymous.GetAsync(Visibility);
        using HttpResponseMessage guestProbe = await anonymous.GetAsync(Probe);
        using HttpResponseMessage unknown = await participant.GetAsync(Probe + "/unregistered");
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Unauthorized, guestCatalog.StatusCode),
            () => Assert.Equal(HttpStatusCode.Unauthorized, guestProbe.StatusCode),
            () => Assert.Equal(HttpStatusCode.Forbidden, unknown.StatusCode));

        await SetModeAsync(administrator, "Off", ready: false);
        await AssertAccessAsync(ordinary, allowed: false);
        await AssertAccessAsync(participant, allowed: false);
        Assert.True(await IsTesterAsync(administrator, membership));

        await AssertAuditAsync(administrator, actor.Id, "admin.tester.changed", "User", target.Id.ToString("D"),
            (false, true), (true, false), (false, true));
        await AssertAuditAsync(administrator, actor.Id, "admin.feature.mode.changed", "Feature", Key,
            ("Off", "Testers"), ("Testers", "Everyone"), ("Everyone", "Off"));
    }

    [RequiresDockerFact]
    public async Task MembershipEdits_PreserveAnExistingAdministratorRoleAndPremiumAccess() {
        using HttpClient administrator = CookieAuthenticationScenario.CreateBrowser(factory);
        using HttpClient participant = CookieAuthenticationScenario.CreateBrowser(factory);
        await CookieAuthenticationScenario.CreateAdministratorAsync(factory, administrator);
        CookieIdentity target = await CookieAuthenticationScenario.RegisterAsync(factory, participant);
        var userId = new UserId(target.Id);
        await ApiRoleSetup.SetAdminAsync(factory.Services, userId);
        DateTimeOffset now = factory.Services.GetRequiredService<TimeProvider>().GetUtcNow();
        await ApiRoleSetup.GrantPremiumAsync(factory.Services, userId, now.AddDays(1).UtcDateTime);
        await CookieAuthenticationScenario.LoginAsync(participant, target.Email);
        JsonElement originalSession = await RestoreAsync(participant);
        string?[] roles = ReadRoles(originalSession);
        Assert.Contains(RoleNames.Admin, roles, StringComparer.Ordinal);
        Assert.Contains(RoleNames.Premium, roles, StringComparer.Ordinal);

        await SetTesterAsync(administrator, TesterPath(target.Id), isTester: true);
        await AssertUnchangedSessionAsync(participant, originalSession, premium: true);
        await SetTesterAsync(administrator, TesterPath(target.Id), isTester: false);
        await AssertUnchangedSessionAsync(participant, originalSession, premium: true);
    }

    [RequiresDockerFact]
    public async Task Tester_CannotReadTheRegistryOrChangeEitherSettingEvenWithARelabeledCookie() {
        using HttpClient administrator = CookieAuthenticationScenario.CreateBrowser(factory);
        using HttpClient browser = CookieAuthenticationScenario.CreateBrowser(factory);
        await CookieAuthenticationScenario.CreateAdministratorAsync(factory, administrator);
        CookieIdentity target = await CookieAuthenticationScenario.RegisterAsync(factory, browser);
        string membership = TesterPath(target.Id);
        await SetTesterAsync(administrator, membership, isTester: true);

        using HttpClient tester = factory.CreateClient();
        AuthenticationResponseCookies.ApplyBrowserSession(tester,
            target.Cookie.Replace(BrowserSessionCookieService.BrowserCookieName, BrowserSessionCookieService.AdminCookieName, StringComparison.Ordinal));
        using HttpResponseMessage registry = await tester.GetAsync(Catalog);
        using HttpResponseMessage read = await tester.GetAsync(membership);
        using HttpResponseMessage update = await tester.PutAsJsonAsync(membership, new { isTester = false });
        using HttpResponseMessage mode = await tester.PutAsJsonAsync(Mode, new { mode = "Everyone" });
        using HttpResponseMessage sso = await browser.PostAsync("/api/v1/auth/admin-sso/start", content: null);
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Forbidden, registry.StatusCode),
            () => Assert.Equal(HttpStatusCode.Forbidden, read.StatusCode),
            () => Assert.Equal(HttpStatusCode.Forbidden, update.StatusCode),
            () => Assert.Equal(HttpStatusCode.Forbidden, mode.StatusCode),
            () => Assert.Equal(HttpStatusCode.Forbidden, sso.StatusCode));
        Assert.True(await IsTesterAsync(administrator, membership));
    }

    [RequiresDockerFact]
    public async Task InvalidWrites_DoNotCreateFlagsOrSilentlyClearMembership() {
        using HttpClient administrator = CookieAuthenticationScenario.CreateBrowser(factory);
        await CookieAuthenticationScenario.CreateAdministratorAsync(factory, administrator);
        using HttpClient browser = CookieAuthenticationScenario.CreateBrowser(factory);
        CookieIdentity target = await CookieAuthenticationScenario.RegisterAsync(factory, browser);
        string membership = TesterPath(target.Id);
        await SetTesterAsync(administrator, membership, isTester: true);
        using HttpResponseMessage missingValue = await administrator.PutAsJsonAsync(membership, new { });
        using HttpResponseMessage missingUser = await administrator.PutAsJsonAsync(TesterPath(Guid.NewGuid()), new { isTester = true });
        using HttpResponseMessage unknown = await administrator.PutAsJsonAsync(Catalog + "/" + UnknownKey, new { mode = "Everyone" });
        using HttpResponseMessage invalid = await administrator.PutAsJsonAsync(Mode, new { mode = "2" });
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.BadRequest, missingValue.StatusCode),
            () => Assert.Equal(HttpStatusCode.NotFound, missingUser.StatusCode),
            () => Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode),
            () => Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode));
        Assert.True(await IsTesterAsync(administrator, membership));
        await AssertModeAsync(administrator, "Off", ready: false);
    }

    private static string TesterPath(Guid userId) => $"/api/v1/admin/users/{userId}/tester";

    private static async Task SetAssistantModeAsync(HttpClient administrator, string mode) {
        using HttpResponseMessage response = await administrator.PutAsJsonAsync(Catalog + "/" + AssistantKey, new { mode });
        response.EnsureSuccessStatusCode();
        JsonElement saved = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Multiple(
            () => Assert.Equal(AssistantKey, saved["key"].GetString()),
            () => Assert.Equal(mode, saved["mode"].GetString()));
    }

    private static async Task AssertAssistantAccessAsync(HttpClient client, bool allowed, bool canChat = false, bool accepted = false) {
        JsonElement keys = await client.GetFromJsonAsync<JsonElement>(Visibility);
        using HttpResponseMessage availability = await client.GetAsync(Assistant + "/availability");
        availability.EnsureSuccessStatusCode();
        JsonElement status = await availability.Content.ReadFromJsonAsync<JsonElement>();
        using HttpResponseMessage chat = await client.GetAsync(Assistant);
        Assert.Multiple(
            () => Assert.Equal(allowed, keys["enabledFeatures"].EnumerateArray().Any(item => item.ValueEquals(AssistantKey))),
            () => Assert.True(availability.Headers.CacheControl?.NoStore),
            () => Assert.All(status.EnumerateObject(), item => Assert.True(item.Name is "enabled" or "consentAccepted")),
            () => Assert.Equal(allowed, status["enabled"].GetBoolean()),
            () => Assert.Equal(allowed ? HttpStatusCode.OK : HttpStatusCode.Forbidden, chat.StatusCode));
        if (allowed) {
            JsonElement state = await chat.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Multiple(
                () => Assert.True(state["enabled"].GetBoolean()),
                () => Assert.Equal(accepted, status["consentAccepted"].GetBoolean()),
                () => Assert.Equal(accepted, state["settings"]["accepted"].GetBoolean()),
                () => Assert.Equal(canChat, state["canChat"].GetBoolean()));
        } else {
            Assert.True(!status.TryGetProperty("consentAccepted", out JsonElement consent) || consent.ValueKind == JsonValueKind.Null);
        }
    }

    private static async Task<bool> IsTesterAsync(HttpClient administrator, string path) =>
        (await administrator.GetFromJsonAsync<JsonElement>(path)).GetProperty("isTester").GetBoolean();

    private static async Task SetTesterAsync(HttpClient administrator, string path, bool isTester) {
        using HttpResponseMessage response = await administrator.PutAsJsonAsync(path, new { isTester });
        response.EnsureSuccessStatusCode();
        JsonElement saved = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(isTester, saved.GetProperty("isTester").GetBoolean());
        Assert.Equal(isTester, await IsTesterAsync(administrator, path));
    }

    private static async Task SetModeAsync(HttpClient administrator, string mode, bool ready) {
        using HttpResponseMessage response = await administrator.PutAsJsonAsync(Mode, new { mode });
        response.EnsureSuccessStatusCode();
        JsonElement saved = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Multiple(
            () => Assert.Equal(mode, saved.GetProperty("mode").GetString()),
            () => Assert.Equal(ready, saved.GetProperty("readyForRemoval").GetBoolean()));
        await AssertModeAsync(administrator, mode, ready);
    }

    private static async Task AssertModeAsync(HttpClient administrator, string mode, bool ready) {
        JsonElement registry = await administrator.GetFromJsonAsync<JsonElement>(Catalog);
        JsonElement feature = Assert.Single(registry.EnumerateArray(), entry => string.Equals(entry.GetProperty("key").GetString(), Key, StringComparison.Ordinal));
        Assert.Multiple(
            () => Assert.Equal("Rollout test", feature.GetProperty("nameEn").GetString()),
            () => Assert.Equal("Проверка запуска", feature.GetProperty("nameRu").GetString()),
            () => Assert.Equal("Integration test", feature.GetProperty("descriptionEn").GetString()),
            () => Assert.Equal("Интеграционный тест", feature.GetProperty("descriptionRu").GetString()),
            () => Assert.Equal(mode, feature.GetProperty("mode").GetString()),
            () => Assert.Equal(ready, feature.GetProperty("readyForRemoval").GetBoolean()),
            () => Assert.DoesNotContain(registry.EnumerateArray(), entry => string.Equals(entry.GetProperty("key").GetString(), UnknownKey, StringComparison.Ordinal)));
    }

    private static async Task AssertAccessAsync(HttpClient client, bool allowed) {
        using HttpResponseMessage operation = await client.GetAsync(Probe);
        using HttpResponseMessage visibility = await client.GetAsync(Visibility);
        visibility.EnsureSuccessStatusCode();
        JsonElement payload = await visibility.Content.ReadFromJsonAsync<JsonElement>();
        string?[] enabled = [.. payload.GetProperty("enabledFeatures").EnumerateArray().Select(item => item.GetString())];
        Assert.Multiple(
            () => Assert.Equal(allowed ? HttpStatusCode.NoContent : HttpStatusCode.Forbidden, operation.StatusCode),
            () => Assert.True(visibility.Headers.CacheControl?.NoStore),
            () => Assert.Equal(allowed, enabled.Contains(Key, StringComparer.Ordinal)),
            () => Assert.DoesNotContain(UnknownKey, enabled, StringComparer.Ordinal));
    }

    private static async Task<JsonElement> RestoreAsync(HttpClient browser) {
        using HttpResponseMessage response = await browser.PostAsync("/api/v1/auth/session", content: null);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }

    private static string?[] ReadRoles(JsonElement session) =>
        [.. session.GetProperty("roles").EnumerateArray().Select(role => role.GetString()).Order(StringComparer.Ordinal)];

    private static async Task AssertUnchangedSessionAsync(HttpClient participant, JsonElement original, bool premium = false) {
        JsonElement session = await RestoreAsync(participant);
        JsonElement billing = await participant.GetFromJsonAsync<JsonElement>("/api/v1/billing/overview");
        Assert.Multiple(
            () => Assert.Equal(original.GetProperty("sessionId").GetGuid(), session.GetProperty("sessionId").GetGuid()),
            () => Assert.Equal(ReadRoles(original), ReadRoles(session)),
            () => Assert.Equal(premium, billing.GetProperty("isPremium").GetBoolean()));
    }

    private static async Task AssertAuditAsync<T>(
        HttpClient administrator, Guid actor, string action, string type, string target, params (T Before, T After)[] expected) {
        AdminAuditPageHttpResponse? audit = await administrator.GetFromJsonAsync<AdminAuditPageHttpResponse>(
            $"/api/v1/admin/audit?actorUserId={actor}&action={action}");
        Assert.NotNull(audit);
        Assert.Equal(expected.Length, audit.TotalItems);
        Assert.All(audit.Items, item => Assert.Multiple(
            () => Assert.Equal(actor, item.ActorUserId),
            () => Assert.Equal(action, item.Action),
            () => Assert.Equal(type, item.TargetType),
            () => Assert.Equal(target, item.TargetId)));
        Assert.Equal(expected, audit.Items.Reverse().Select(item => {
            using var data = JsonDocument.Parse(item.Metadata!);
            return (data.RootElement.GetProperty("before").Deserialize<T>()!, data.RootElement.GetProperty("after").Deserialize<T>()!);
        }));
    }

    [ExcludeFromCodeCoverage]
    public sealed class Factory : PostgresApiWebApplicationFactory {
        protected override void ConfigureWebHost(IWebHostBuilder builder) {
            base.ConfigureWebHost(builder);
            builder.ConfigureServices(services => {
                services.AddSingleton(new FeatureDefinition(Key, "Rollout test", "Проверка запуска", "Integration test", "Интеграционный тест"));
                var manager = (ApplicationPartManager)services.Single(service => service.ServiceType == typeof(ApplicationPartManager)).ImplementationInstance!;
                manager.ApplicationParts.Add(new AssemblyPart(typeof(FeatureRolloutProbeController).Assembly));
            });
        }
    }
}
