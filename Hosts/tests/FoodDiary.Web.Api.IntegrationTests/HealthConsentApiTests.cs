using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Cycles.Domain.Contracts.Enums;
using FoodDiary.Modules.Cycles.Presentation.Requests;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class HealthConsentApiTests(ApiWebApplicationFactory factory) : IClassFixture<ApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task HealthConsent_GatesDiaryAccessWithoutEndingBrowserSessionAsync() {
        using HttpClient browser = CookieAuthenticationScenario.CreateBrowser(factory);
        CookieIdentity identity = await CookieAuthenticationScenario.RegisterAsync(factory, browser);

        await AssertConsentRequiredAsync(browser);
        await CookieAuthenticationScenario.AssertIdentityAsync(browser, identity.Id);

        await browser.GrantHealthTrackingConsentAsync();
        using HttpResponseMessage allowed = await browser.GetAsync("/api/v1/meals?page=1&limit=10");
        Assert.Equal(HttpStatusCode.OK, allowed.StatusCode);

        await RevokeHealthConsentAsync(browser);
        await AssertConsentRequiredAsync(browser);
        await CookieAuthenticationScenario.AssertIdentityAsync(browser, identity.Id);
    }

    [RequiresDockerFact]
    public async Task CyclePrivacy_AfterRevocation_OnlyOwnerCanReadConsentFlagsAndEraseProfileAsync() {
        const string privacyRoute = "/api/v1/cycles/privacy";
        using HttpClient owner = CookieAuthenticationScenario.CreateBrowser(factory);
        CookieIdentity identity = await CookieAuthenticationScenario.RegisterAsync(factory, owner);
        await owner.GrantHealthTrackingConsentAsync();
        using HttpResponseMessage created = await owner.PostAsJsonAsync("/api/v1/cycles", new CreateCycleHttpRequest(
            new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc), (int)CycleTrackingMode.PeriodTracking,
            AverageCycleLength: 28, AveragePeriodLength: 5, LutealLength: 14, IsRegular: false,
            IsOnboardingComplete: true, ShowFertilityEstimates: false, DiscreetNotifications: true,
            Notes: "Private journal", CycleTrackingConsentGranted: true, NutritionInsightsConsentGranted: true,
            FertilitySignalsConsentGranted: true));
        created.EnsureSuccessStatusCode();
        Guid profileId = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
        string profileRoute = $"/api/v1/cycles/{profileId}";
        using HttpResponseMessage rejected = await owner.PutAsJsonAsync(
            $"{profileRoute}/consents/{(int)CycleConsentPurpose.CycleTracking}", new { granted = false });
        Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);
        using HttpResponseMessage revoked = await owner.PutAsJsonAsync(
            $"{profileRoute}/consents/{(int)CycleConsentPurpose.FertilitySignals}", new { granted = false });
        revoked.EnsureSuccessStatusCode();
        await RevokeHealthConsentAsync(owner);

        using HttpClient other = CookieAuthenticationScenario.CreateBrowser(factory);
        using HttpResponseMessage anonymous = await other.GetAsync(privacyRoute);
        Assert.Equal(HttpStatusCode.Unauthorized, anonymous.StatusCode);
        await CookieAuthenticationScenario.RegisterAsync(factory, other);
        using HttpResponseMessage foreign = await other.GetAsync($"{privacyRoute}?userId={identity.Id}");
        Assert.Equal(HttpStatusCode.NoContent, foreign.StatusCode);
        using HttpResponseMessage forbiddenDelete = await other.DeleteAsync(profileRoute);
        Assert.Equal(HttpStatusCode.NotFound, forbiddenDelete.StatusCode);

        using HttpResponseMessage privacy = await owner.GetAsync(privacyRoute);
        Assert.Equal(HttpStatusCode.OK, privacy.StatusCode);
        JsonElement flags = await privacy.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Multiple(
            () => Assert.True(privacy.Headers.CacheControl?.NoStore),
            () => Assert.Equal(3, flags.GetPropertyCount()),
            () => Assert.Equal(profileId, flags.GetProperty("id").GetGuid()),
            () => Assert.True(flags.GetProperty("nutritionInsightsConsentGranted").GetBoolean()),
            () => Assert.False(flags.GetProperty("fertilitySignalsConsentGranted").GetBoolean()));
        await AssertConsentRequiredAsync(owner, "/api/v1/cycles/current");
        await AssertConsentRequiredAsync(owner, "/api/v1/cycles/current/nutrition-summary?dateFrom=2026-01-01&dateTo=2026-02-01");
        using HttpResponseMessage blocked = await owner.PutAsJsonAsync(
            $"{profileRoute}/consents/{(int)CycleConsentPurpose.FertilitySignals}", new { granted = true });
        Assert.Equal(HttpStatusCode.Forbidden, blocked.StatusCode);

        using HttpResponseMessage deleted = await owner.DeleteAsync(profileRoute);
        Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        using HttpResponseMessage empty = await owner.GetAsync(privacyRoute);
        Assert.Equal(HttpStatusCode.NoContent, empty.StatusCode);
    }

    private static async Task RevokeHealthConsentAsync(HttpClient browser) {
        using HttpResponseMessage revoked = await browser.PutAsJsonAsync("/api/v1/users/privacy", new {
            Purpose = PrivacyConsentPurpose.HealthTracking,
            Granted = false,
            NoticeVersion = PrivacyNoticeVersions.Current,
        });
        Assert.Equal(HttpStatusCode.NoContent, revoked.StatusCode);
    }

    private static async Task AssertConsentRequiredAsync(HttpClient browser, string route = "/api/v1/meals?page=1&limit=10") {
        using HttpResponseMessage response = await browser.GetAsync(route);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        JsonElement error = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Privacy.HealthConsentRequired", error.GetProperty("error").GetString());
    }
}
