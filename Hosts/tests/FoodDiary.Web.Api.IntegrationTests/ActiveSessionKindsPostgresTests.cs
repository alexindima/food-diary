using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Identity.Presentation.Security;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class ActiveSessionKindsPostgresTests(PostgresApiWebApplicationFactory factory) : IClassFixture<PostgresApiWebApplicationFactory> {
    private const string Sessions = "/api/v1/auth/sessions";

    [RequiresDockerFact]
    public async Task BotAccess_ExpiresWithTheAccessTokenAndRemainsRevocableWithoutShowingAsADevice() {
        const string botSecret = "session-kind-integration-test-secret";
        await using WebApplicationFactory<Program> app = factory.WithWebHostBuilder(builder => builder.ConfigureAppConfiguration((_, config) =>
            config.AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
                ["TelegramBot:ApiSecret"] = botSecret,
                ["Jwt:ExpirationMinutes"] = "17",
            })));
        long telegramUserId = Random.Shared.NextInt64(1_000_000, 900_000_000);
        string email = $"bot-session-{Guid.NewGuid():N}@example.com";
        var owner = User.Create(email, new TestPasswordHasher().Hash(CookieAuthenticationScenario.Password));
        owner.SetEmailConfirmed(isConfirmed: true);
        owner.LinkTelegram(telegramUserId);
        await using (AsyncServiceScope scope = app.Services.CreateAsyncScope()) {
            FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            db.Users.Add(owner);
            await db.SaveChangesAsync();
        }
        using HttpClient browser = app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        await CookieAuthenticationScenario.LoginAsync(browser, email);
        using HttpClient bot = app.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = false });
        bot.DefaultRequestHeaders.Add(TelegramBotSecretAuthorizationFilter.SecretHeaderName, botSecret);
        using HttpResponseMessage login = await bot.PostAsJsonAsync("/api/v1/auth/telegram/bot/auth", new { telegramUserId });
        login.EnsureSuccessStatusCode();
        JsonElement authentication = await login.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Multiple(
            () => Assert.False(login.Headers.Contains("Set-Cookie")),
            () => Assert.False(authentication.TryGetProperty("refreshToken", out _)));
        string token = authentication.GetProperty("accessToken").GetString()!;
        bot.DefaultRequestHeaders.Remove(TelegramBotSecretAuthorizationFilter.SecretHeaderName);
        bot.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
        await CookieAuthenticationScenario.AssertIdentityAsync(bot, owner.Id.Value);
        await using (AsyncServiceScope scope = app.Services.CreateAsyncScope()) {
            FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            UserRefreshTokenSession proof = await db.Set<UserRefreshTokenSession>().AsNoTracking()
                .SingleAsync(session => session.UserId == owner.Id && session.AuthProvider == "telegram-bot");
            Assert.Equal(new JwtSecurityTokenHandler().ReadJwtToken(token).ValidTo, proof.ExpiresAtUtc);
        }
        JsonElement listed = await browser.GetFromJsonAsync<JsonElement>(Sessions);
        Assert.True(Assert.Single(listed.EnumerateArray()).GetProperty("isCurrent").GetBoolean());

        using HttpResponseMessage revoked = await browser.DeleteAsync(Sessions);
        Assert.Equal(HttpStatusCode.NoContent, revoked.StatusCode);
        using HttpResponseMessage denied = await bot.GetAsync("/api/v1/users/info");
        Assert.Equal(HttpStatusCode.Unauthorized, denied.StatusCode);
        await CookieAuthenticationScenario.AssertIdentityAsync(browser, owner.Id.Value);
    }

    [RequiresDockerFact]
    public async Task SessionPages_OmitHistoricalBotRowsBeforePagingAndDistinguishLoginsWithTheSameBrowser() {
        using HttpClient browser = CookieAuthenticationScenario.CreateBrowser(factory);
        CookieIdentity owner = await CookieAuthenticationScenario.RegisterAsync(factory, browser);
        DateTime now = DateTime.UtcNow;
        DateTime started = now.Date.AddDays(-1);
        DateTime active = started.AddHours(1);
        UserRefreshTokenSession Previous(string provider, DateTime created) =>
            UserRefreshTokenSession.Create(RefreshTokenSessionId.New(), new UserId(owner.Id), refreshTokenHash: "unused-test-hash",
                rememberMe: false, authProvider: provider, ipAddress: null, userAgent: "Android Chrome/159 Mobile",
                nowUtc: created, expiresAtUtc: now.AddDays(28));

        UserRefreshTokenSession bot = Previous("telegram-bot", now.AddMinutes(-1));
        UserRefreshTokenSession admin = Previous("google", now.AddMinutes(-2));
        admin.GrantAdminAccess(now.AddMinutes(58));
        admin.ConvertToBrowserSession("admin", securityVersion: 1, nowUtc: admin.CreatedAtUtc);
        UserRefreshTokenSession legacyAdmin = Previous("admin-sso", now.AddMinutes(-3));
        legacyAdmin.ConvertToBrowserSession("legacy-admin", securityVersion: 1, nowUtc: legacyAdmin.CreatedAtUtc);
        UserRefreshTokenSession miniApp = Previous("telegram", now.AddMinutes(-4));
        UserRefreshTokenSession web = Previous("telegram", started);
        web.ConvertToBrowserSession("web", securityVersion: 1, nowUtc: started, allowRenewal: true);
        web.RefreshBrowserSession(securityVersion: 1, nowUtc: active);
        await using (AsyncServiceScope scope = factory.Services.CreateAsyncScope()) {
            FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            db.AddRange(bot, admin, legacyAdmin, miniApp, web);
            await db.SaveChangesAsync();
        }

        JsonElement first = await browser.GetFromJsonAsync<JsonElement>($"{Sessions}?page=1&limit=3");
        JsonElement second = await browser.GetFromJsonAsync<JsonElement>($"{Sessions}?page=2&limit=3");
        Assert.Equal(3, first.GetArrayLength());
        Assert.Equal(2, second.GetArrayLength());
        Assert.Multiple(
            () => Assert.True(first[0].GetProperty("isCurrent").GetBoolean()),
            () => Assert.Equal("browser", first[0].GetProperty("sessionKind").GetString()),
            () => AssertSession(first[1], admin, "admin"),
            () => AssertSession(first[2], legacyAdmin, "admin"),
            () => AssertSession(second[0], miniApp, "telegram-mini-app"),
            () => AssertSession(second[1], web, "browser"),
            () => Assert.Equal(started, second[1].GetProperty("createdAtUtc").GetDateTime()),
            () => Assert.Equal(active, second[1].GetProperty("lastActiveAtUtc").GetDateTime()));

        using HttpResponseMessage revoked = await browser.DeleteAsync($"{Sessions}/{miniApp.Id}");
        Assert.Equal(HttpStatusCode.NoContent, revoked.StatusCode);
        JsonElement remaining = await browser.GetFromJsonAsync<JsonElement>(Sessions);
        Assert.Multiple(
            () => Assert.DoesNotContain(remaining.EnumerateArray(), item => item.GetProperty("id").GetGuid() == miniApp.Id.Value),
            () => Assert.Contains(remaining.EnumerateArray(), item => item.GetProperty("id").GetGuid() == web.Id.Value));
    }

    private static void AssertSession(JsonElement item, UserRefreshTokenSession session, string kind) {
        Assert.Equal(session.Id.Value, item.GetProperty("id").GetGuid());
        Assert.Equal(session.AuthProvider, item.GetProperty("authProvider").GetString());
        Assert.Equal(kind, item.GetProperty("sessionKind").GetString());
        Assert.False(item.GetProperty("isCurrent").GetBoolean());
    }
}
