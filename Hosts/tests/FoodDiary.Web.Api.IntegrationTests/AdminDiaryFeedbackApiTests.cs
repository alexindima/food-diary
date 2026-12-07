using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class AdminDiaryFeedbackApiTests(CookieExpiryApiWebApplicationFactory factory) : IClassFixture<CookieExpiryApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task PreviewAndConfirmation_UseTheCurrentProfileAndQueueOnlyOnceAsync() {
        using HttpClient administrator = CookieAuthenticationScenario.CreateBrowser(factory);
        await CookieAuthenticationScenario.CreateAdministratorAsync(factory, administrator);
        using HttpClient browser = CookieAuthenticationScenario.CreateBrowser(factory);
        CookieIdentity target = await CookieAuthenticationScenario.RegisterAsync(factory, browser);
        string path = $"/api/v1/admin/users/{target.Id}/diary-feedback";
        await SetLanguageAsync("ru", expireTrial: true);

        using HttpResponseMessage forbidden = await browser.GetAsync(path);
        Assert.Equal(HttpStatusCode.Unauthorized, forbidden.StatusCode);
        using HttpResponseMessage previewResponse = await administrator.GetAsync(path);
        previewResponse.EnsureSuccessStatusCode();
        Assert.True(previewResponse.Headers.CacheControl?.NoStore);
        JsonElement russianPreview = await previewResponse.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("ru", russianPreview["language"].GetString());
        Assert.Equal(target.Email, russianPreview["recipient"].GetString());
        Assert.Contains("дневник питания", russianPreview["textBody"].GetString(), StringComparison.Ordinal);
        await AssertOutboxAsync(expected: null);

        JsonElement expiredList = await administrator.GetFromJsonAsync<JsonElement>("/api/v1/admin/users?expiredTrialWithoutSubscriptionOnly=true");
        Assert.Equal(target.Id, Assert.Single(expiredList["data"].EnumerateArray())["id"].GetGuid());

        await SetLanguageAsync("en");
        using HttpResponseMessage stale = await administrator.PostAsJsonAsync(path, new { confirmationToken = russianPreview["confirmationToken"].GetString() });
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        await AssertOutboxAsync(expected: null);

        JsonElement englishPreview = await administrator.GetFromJsonAsync<JsonElement>(path);
        Assert.Equal("en", englishPreview["language"].GetString());
        Assert.Contains("food diary", englishPreview["textBody"].GetString(), StringComparison.Ordinal);
        var confirmation = new { confirmationToken = englishPreview["confirmationToken"].GetString() };
        HttpResponseMessage[] responses = await Task.WhenAll(
            administrator.PostAsJsonAsync(path, confirmation),
            administrator.PostAsJsonAsync(path, confirmation));
        foreach (HttpResponseMessage response in responses) {
            using (response) {
                Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
            }
        }
        Assert.Equal("queued", (await administrator.GetFromJsonAsync<JsonElement>(path))["status"].GetString());
        await AssertOutboxAsync(englishPreview);

        async Task SetLanguageAsync(string language, bool expireTrial = false) {
            await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
            FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            var userId = new UserId(target.Id);
            User user = await context.Users.SingleAsync(account => account.Id == userId);
            user.SetLanguage(language);
            if (expireTrial) {
                user.StartPremiumTrial(factory.Clock.UtcNow.UtcDateTime.AddDays(-8), TimeSpan.FromDays(7));
            }
            await context.SaveChangesAsync();
        }

        async Task AssertOutboxAsync(JsonElement? expected) {
            await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
            SharedPersistenceDbContext context = scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>();
            var emails = await context.EmailOutbox.Where(email => email.Purpose == "diary_feedback")
                .Select(email => new { email.Subject, email.HtmlBody, email.TextBody, email.ToAddressesJson, email.ReplyTo })
                .ToListAsync();
            if (expected is not { } preview) {
                Assert.Empty(emails);
                return;
            }

            Assert.Collection(emails, email => Assert.Multiple(
                () => Assert.Equal(preview["subject"].GetString(), email.Subject),
                () => Assert.Equal(preview["htmlBody"].GetString(), email.HtmlBody),
                () => Assert.Equal(preview["textBody"].GetString(), email.TextBody),
                () => Assert.Equal(target.Email, Assert.Single(JsonSerializer.Deserialize<string[]>(email.ToAddressesJson)!)),
                () => Assert.Equal("feedback@fooddiary.club", email.ReplyTo)));
        }
    }
}
