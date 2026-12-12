using System.Net;
using System.Text;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Billing;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Options;
using MsOptions = Microsoft.Extensions.Options.Options;

namespace FoodDiary.Modules.Billing.Infrastructure.Tests.Services;

public sealed partial class BillingGatewayTests {
    [Fact]
    public async Task PaddleCreatePortalSession_WhenConfigured_MapsOverviewUrl() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""
                {
                  "data": {
                    "urls": {
                      "general": { "overview": "https://customers.paddle.com/portal" }
                    }
                  }
                }
                """),
        });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
            }));

        Result<BillingPortalSessionModel> result = await gateway.CreatePortalSessionAsync(
            new BillingPortalSessionRequestModel("ctm_123"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal("https://customers.paddle.com/portal", result.Value.Url);
        Assert.NotNull(handler.LastRequest);
        Assert.Equal("https://api.paddle.test/customers/ctm_123/portal-sessions", handler.LastRequest.RequestUri?.ToString());
    }

    [Fact]
    public async Task PaddleCreatePortalSession_WhenProviderNotConfigured_ReturnsProviderNotConfigured() {
        var gateway = new PaddleBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new PaddleOptions()));

        Result<BillingPortalSessionModel> result = await gateway.CreatePortalSessionAsync(
            new BillingPortalSessionRequestModel("ctm_123"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task PaddleCreatePortalSession_WhenOverviewUrlMissing_ReturnsProviderOperationFailure() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""{ "data": { "urls": { "general": { "overview": "" } } } }"""),
        });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
            }));

        Result<BillingPortalSessionModel> result = await gateway.CreatePortalSessionAsync(
            new BillingPortalSessionRequestModel("ctm_123"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Contains("portal URL is invalid", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task PaddleCreatePortalSession_WhenProviderReturnsError_ReturnsFailure() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.BadGateway) {
            ReasonPhrase = "Bad Gateway",
            Content = new StringContent("upstream", Encoding.UTF8, "text/plain"),
        });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
            }));

        Result<BillingPortalSessionModel> result = await gateway.CreatePortalSessionAsync(
            new BillingPortalSessionRequestModel("ctm_123"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Contains("HTTP status 502", result.Error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("upstream", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task PaddleCreatePortalSession_WhenResponseBodyExceedsLimit_FailsClosed() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = new ByteArrayContent(new byte[(1024 * 1024) + 1]),
        });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
            }));

        Result<BillingPortalSessionModel> result = await gateway.CreatePortalSessionAsync(
            new BillingPortalSessionRequestModel("ctm_123"),
            CancellationToken.None);

        Assert.Multiple(() => {
            Assert.True(result.IsFailure);
            Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
            Assert.Contains("oversized", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        });
    }
}
