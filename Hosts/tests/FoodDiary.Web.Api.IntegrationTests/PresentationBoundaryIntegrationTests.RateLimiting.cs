using System.Net;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.Extensions.DependencyInjection;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Users.Presentation.Requests;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class PresentationBoundaryIntegrationTests {
    [RequiresDockerFact]
    public async Task Login_WhenRateLimitExceeded_ReturnsTooManyRequestsContract() {
        await using WebApplicationFactory<Program> limitedFactory = apiFactory.WithWebHostBuilder(builder => {
            builder.ConfigureAppConfiguration((_, configBuilder) => {
                configBuilder.AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
                    ["RateLimiting:PasswordLogin:PermitLimit"] = "5",
                    ["RateLimiting:PasswordLogin:WindowSeconds"] = "60",
                });
            });
        });
        HttpClient client = limitedFactory.CreateClient();
        var request = new LoginHttpRequest("missing-user@example.com", "Password123!");
        HttpResponseMessage? lastResponse = null;

        for (int i = 0; i < 6; i++) {
            lastResponse = await client.PostAsJsonAsync("/api/v1/auth/login", request);
        }

        ErrorPayload? payload = await lastResponse!.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Equal(HttpStatusCode.TooManyRequests, lastResponse.StatusCode);
        Assert.NotNull(lastResponse.Headers.RetryAfter);
        Assert.NotNull(payload);
        Assert.Equal("RateLimit.Exceeded", payload.Error);
        Assert.False(string.IsNullOrWhiteSpace(payload.TraceId));
    }

    [RequiresDockerFact]
    public async Task TestDeliveryRateLimit_IsPartitionedByAuthenticatedUser() {
        await using WebApplicationFactory<Program> limitedFactory = testAuthFactory.WithWebHostBuilder(builder => {
            builder.ConfigureAppConfiguration((_, configBuilder) => {
                configBuilder.AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
                    ["RateLimiting:TestDelivery:PermitLimit"] = "1",
                    ["RateLimiting:TestDelivery:WindowSeconds"] = "60",
                });
            });
        });
        var first = User.Create($"test-mail-{Guid.NewGuid():N}@example.test", "hash");
        first.SetLanguage("ru");
        var second = User.Create($"test-mail-{Guid.NewGuid():N}@example.test", "hash");
        var withoutConsent = User.Create($"test-mail-{Guid.NewGuid():N}@example.test", "hash");
        // The dashboard route requires health tracking consent before invoking its command.
        first.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        second.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        await using (AsyncServiceScope scope = testAuthFactory.Services.CreateAsyncScope()) {
            FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            db.Users.AddRange(first, second, withoutConsent);
            await db.SaveChangesAsync();
        }
        IEmailTransport transport = limitedFactory.Services.GetRequiredService<IEmailTransport>();
        Assert.Empty(transport.ReceivedCalls());
        using HttpClient anonymous = limitedFactory.CreateClient();
        using HttpClient missingConsent = CreateTestUserClient(limitedFactory, withoutConsent.Id.Value);
        using HttpClient firstUserClient = CreateTestUserClient(limitedFactory, first.Id.Value);
        using HttpClient secondUserClient = CreateTestUserClient(limitedFactory, second.Id.Value);

        const string route = "/api/v1/dashboard/test-email";
        using HttpResponseMessage unauthenticated = await anonymous.PostAsync(route, content: null);
        Assert.Equal(HttpStatusCode.Unauthorized, unauthenticated.StatusCode);
        using HttpResponseMessage denied = await missingConsent.PostAsync(route, content: null);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        ErrorPayload? consentError = await denied.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);
        Assert.Equal("Privacy.HealthConsentRequired", consentError?.Error);
        Assert.Empty(transport.ReceivedCalls());

        using HttpResponseMessage firstUserInitial = await firstUserClient.PostAsync(route, content: null);
        using HttpResponseMessage secondUserInitial = await secondUserClient.PostAsync(route, content: null);
        using HttpResponseMessage firstUserLimited = await firstUserClient.PostAsync(route, content: null);
        ErrorPayload? payload = await firstUserLimited.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.NoContent, firstUserInitial.StatusCode),
            () => Assert.Equal(HttpStatusCode.NoContent, secondUserInitial.StatusCode),
            () => Assert.Equal(HttpStatusCode.TooManyRequests, firstUserLimited.StatusCode),
            () => Assert.NotNull(firstUserLimited.Headers.RetryAfter),
            () => Assert.Equal("RateLimit.Exceeded", payload?.Error),
            () => Assert.False(string.IsNullOrWhiteSpace(payload?.TraceId)));
        await transport.Received(2).SendAsync(Arg.Any<EmailMessage>(), Arg.Any<CancellationToken>());
        await transport.Received(1).SendAsync(Arg.Is<EmailMessage>(message =>
            message.ToAddresses.Single() == first.Email && message.Subject == "Тестовое письмо FoodDiary"), Arg.Any<CancellationToken>());
        await transport.Received(1).SendAsync(Arg.Is<EmailMessage>(message =>
            message.ToAddresses.Single() == second.Email && message.Subject == "FoodDiary test email"), Arg.Any<CancellationToken>());
    }

    [RequiresDockerFact]
    public async Task SecretVerificationRateLimit_IsPartitionedByAuthenticatedUser() {
        await using WebApplicationFactory<Program> limitedFactory = testAuthFactory.WithWebHostBuilder(builder => {
            builder.ConfigureAppConfiguration((_, configBuilder) => {
                configBuilder.AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
                    ["RateLimiting:SecretVerification:PermitLimit"] = "1",
                    ["RateLimiting:SecretVerification:WindowSeconds"] = "60",
                });
            });
        });
        HttpClient firstUserClient = CreateTestUserClient(limitedFactory, Guid.NewGuid());
        HttpClient secondUserClient = CreateTestUserClient(limitedFactory, Guid.NewGuid());
        var request = new ChangePasswordHttpRequest("current-password", "different-password");

        HttpResponseMessage firstUserInitial = await firstUserClient.PatchAsJsonAsync("/api/v1/users/password", request);
        HttpResponseMessage secondUserInitial = await secondUserClient.PatchAsJsonAsync("/api/v1/users/password", request);
        HttpResponseMessage firstUserLimited = await firstUserClient.PatchAsJsonAsync("/api/v1/users/password", request);
        ErrorPayload? payload = await firstUserLimited.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Multiple(
            () => Assert.NotEqual(HttpStatusCode.TooManyRequests, firstUserInitial.StatusCode),
            () => Assert.NotEqual(HttpStatusCode.TooManyRequests, secondUserInitial.StatusCode),
            () => Assert.Equal(HttpStatusCode.TooManyRequests, firstUserLimited.StatusCode),
            () => Assert.NotNull(firstUserLimited.Headers.RetryAfter),
            () => Assert.Equal("RateLimit.Exceeded", payload?.Error),
            () => Assert.False(string.IsNullOrWhiteSpace(payload?.TraceId)));
    }

    [RequiresDockerFact]
    public async Task FoodDataRateLimit_IsPartitionedByAuthenticatedUser() {
        await using WebApplicationFactory<Program> limitedFactory = testAuthFactory.WithWebHostBuilder(builder => {
            builder.ConfigureAppConfiguration((_, configBuilder) => {
                configBuilder.AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
                    ["RateLimiting:FoodData:PermitLimit"] = "1",
                    ["RateLimiting:FoodData:WindowSeconds"] = "60",
                });
            });
        });
        HttpClient firstUserClient = CreateTestUserClient(limitedFactory, Guid.NewGuid());
        HttpClient secondUserClient = CreateTestUserClient(limitedFactory, Guid.NewGuid());

        HttpResponseMessage firstUserInitial = await firstUserClient.GetAsync("/api/v1/products/suggestions?search=");
        HttpResponseMessage secondUserInitial = await secondUserClient.GetAsync("/api/v1/products/suggestions?search=");
        HttpResponseMessage firstUserLimited = await firstUserClient.GetAsync("/api/v1/products/suggestions?search=");
        ErrorPayload? payload = await firstUserLimited.Content.ReadFromJsonAsync<ErrorPayload>(JsonOptions);

        Assert.Multiple(
            () => Assert.NotEqual(HttpStatusCode.TooManyRequests, firstUserInitial.StatusCode),
            () => Assert.NotEqual(HttpStatusCode.TooManyRequests, secondUserInitial.StatusCode),
            () => Assert.Equal(HttpStatusCode.TooManyRequests, firstUserLimited.StatusCode),
            () => Assert.NotNull(firstUserLimited.Headers.RetryAfter),
            () => Assert.Equal("RateLimit.Exceeded", payload?.Error),
            () => Assert.False(string.IsNullOrWhiteSpace(payload?.TraceId)));
    }
}
