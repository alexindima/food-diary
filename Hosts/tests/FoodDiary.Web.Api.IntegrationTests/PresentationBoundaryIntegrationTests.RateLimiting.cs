using System.Net;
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
        HttpClient firstUserClient = CreateTestUserClient(limitedFactory, Guid.NewGuid());
        HttpClient secondUserClient = CreateTestUserClient(limitedFactory, Guid.NewGuid());

        HttpResponseMessage firstUserInitial = await firstUserClient.PostAsync("/api/v1/dashboard/test-email", content: null);
        HttpResponseMessage secondUserInitial = await secondUserClient.PostAsync("/api/v1/dashboard/test-email", content: null);
        HttpResponseMessage firstUserLimited = await firstUserClient.PostAsync("/api/v1/dashboard/test-email", content: null);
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
