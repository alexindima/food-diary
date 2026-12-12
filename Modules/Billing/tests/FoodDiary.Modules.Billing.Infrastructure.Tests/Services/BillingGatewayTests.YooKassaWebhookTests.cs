using System.Net;
using System.Text;
using System.Text.Json;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Billing;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Options;
using MsOptions = Microsoft.Extensions.Options.Options;

namespace FoodDiary.Modules.Billing.Infrastructure.Tests.Services;

public sealed partial class BillingGatewayTests {
    [Fact]
    public async Task YooKassaWebhook_WhenPayloadBlank_ReturnsRequiredFailure() {
        var gateway = new YooKassaBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync("   ", signatureHeader: "", CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Validation.Required", result.Error.Code);
    }

    [Fact]
    public async Task YooKassaWebhook_WhenProviderNotConfigured_ReturnsProviderNotConfigured() {
        var gateway = new YooKassaBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new YooKassaOptions()));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            "{\"event\":\"payment.succeeded\",\"object\":{\"id\":\"pay_123\"}}",
            signatureHeader: "",
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task YooKassaWebhook_WhenPayloadJsonInvalid_ReturnsWebhookValidationFailure() {
        var gateway = new YooKassaBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync("not-json", signatureHeader: "", CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
    }

    [Theory]
    [InlineData("{\"event\":\"refund.succeeded\",\"object\":{\"id\":\"pay_123\"}}")]
    [InlineData("{\"event\":\"payment.succeeded\",\"object\":null}")]
    [InlineData("{\"event\":\"   \",\"object\":{\"id\":\"pay_123\"}}")]
    public async Task YooKassaWebhook_WhenNotificationIgnored_ReturnsNullWithoutFetchingPayment(string payload) {
        var handler = new RecordingHttpMessageHandler();
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(payload, signatureHeader: "", CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Null(result.Value);
        Assert.Empty(handler.Requests);
    }

    [Theory]
    [InlineData("../payments")]
    [InlineData("pay_123?expand=true")]
    [InlineData("pay/123")]
    [InlineData("pay 123")]
    public async Task YooKassaWebhook_WhenPaymentIdContainsInvalidCharacters_RejectsWithoutFetchingPayment(
        string paymentId) {
        var handler = new RecordingHttpMessageHandler();
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));
        string payload = JsonSerializer.Serialize(new {
            @event = "payment.succeeded",
            @object = new { id = paymentId },
        });

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            signatureHeader: "",
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task YooKassaWebhook_WhenPaymentIdIsOversized_RejectsWithoutFetchingPayment() {
        var handler = new RecordingHttpMessageHandler();
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));
        string payload = JsonSerializer.Serialize(new {
            @event = "payment.succeeded",
            @object = new { id = new string('p', 129) },
        });

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            signatureHeader: "",
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Empty(handler.Requests);
    }

    [Fact]
    public async Task YooKassaWebhook_WhenFetchPaymentFails_ReturnsProviderFailure() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.BadGateway) {
            ReasonPhrase = "Bad Gateway",
            Content = new StringContent("upstream", Encoding.UTF8, "text/plain"),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            "{\"event\":\"payment.succeeded\",\"object\":{\"id\":\"pay_123\"}}",
            signatureHeader: "",
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Contains("HTTP status 502", result.Error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("upstream", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task YooKassaWebhook_WhenVerificationFetchReturnsDifferentPayment_ReturnsValidationFailure() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""
                {
                  "id": "pay_other",
                  "status": "succeeded",
                  "paid": true,
                  "amount": { "value": "299.00", "currency": "RUB" },
                  "payment_method": { "id": "pm_123" },
                  "metadata": {},
                  "created_at": "2026-05-06T00:00:00Z",
                  "captured_at": "2026-05-06T00:01:00Z"
                }
                """),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new YooKassaOptions {
                ShopId = "shop",
                SecretKey = "secret",
                ApiBaseUrl = "https://api.yookassa.test/v3",
                PremiumMonthlyAmount = "299",
                PremiumYearlyAmount = "2990",
                ReturnUrl = "https://app.example/billing/return",
            }));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            "{\"event\":\"payment.succeeded\",\"object\":{\"id\":\"pay_123\",\"status\":\"succeeded\",\"paid\":true}}",
            signatureHeader: "",
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
    }

    [Fact]
    public async Task YooKassaWebhook_WhenPaymentSucceeded_MapsActiveSubscriptionEvent() {
        var userId = Guid.NewGuid();
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent($$"""
                {
                  "id": "pay_123",
                  "status": "succeeded",
                  "paid": true,
                  "amount": { "value": "299.00", "currency": "RUB" },
                  "payment_method": { "id": "pm_123" },
                  "metadata": {
                    "user_id": "{{userId}}",
                    "plan": "monthly"
                  },
                  "created_at": "2026-05-06T00:00:00Z",
                  "captured_at": "2026-05-06T00:01:00Z"
                }
                """),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new YooKassaOptions {
                ShopId = "shop",
                SecretKey = "secret",
                ApiBaseUrl = "https://api.yookassa.test/v3",
                PremiumMonthlyAmount = "299",
                PremiumYearlyAmount = "2990",
                ReturnUrl = "https://app.example/billing/return",
            }));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            "{\"event\":\"payment.succeeded\",\"object\":{\"id\":\"pay_123\"}}",
            signatureHeader: "",
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.NotNull(result.Value);
        Assert.Equal("payment.succeeded:pay_123:succeeded", result.Value.EventId);
        Assert.Equal("payment.succeeded", result.Value.EventType);
        Assert.Equal(userId.ToString(), result.Value.ExternalCustomerId);
        Assert.Equal("pay_123", result.Value.ExternalSubscriptionId);
        Assert.Equal("pm_123", result.Value.ExternalPaymentMethodId);
        Assert.Equal("monthly", result.Value.Plan);
        Assert.Equal("active", result.Value.Status);
        Assert.Equal(new DateTime(2026, 5, 6, 0, 1, 0, DateTimeKind.Utc), result.Value.CurrentPeriodStartUtc);
        Assert.Equal(new DateTime(2026, 6, 6, 0, 1, 0, DateTimeKind.Utc), result.Value.CurrentPeriodEndUtc);
        Assert.Equal(299.00m, result.Value.Amount);
        Assert.Equal("RUB", result.Value.Currency);
        Assert.Equal(userId, result.Value.UserId);
    }

    [Fact]
    public async Task YooKassaWebhook_WhenPayloadEventIsCanceledButFetchedPaymentSucceeded_MapsVerifiedActiveEvent() {
        var userId = Guid.NewGuid();
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent($$"""
                {
                  "id": "pay_123",
                  "status": "succeeded",
                  "paid": true,
                  "amount": { "value": "299.00", "currency": "RUB" },
                  "payment_method": { "id": "pm_123" },
                  "metadata": {
                    "user_id": "{{userId}}",
                    "plan": "monthly"
                  },
                  "created_at": "2026-05-06T00:00:00Z",
                  "captured_at": "2026-05-06T00:01:00Z"
                }
                """),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new YooKassaOptions {
                ShopId = "shop",
                SecretKey = "secret",
                ApiBaseUrl = "https://api.yookassa.test/v3",
                PremiumMonthlyAmount = "299",
                PremiumYearlyAmount = "2990",
                ReturnUrl = "https://app.example/billing/return",
            }));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            "{\"event\":\"payment.canceled\",\"object\":{\"id\":\"pay_123\"}}",
            signatureHeader: "",
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.NotNull(result.Value);
        Assert.Equal("payment.succeeded", result.Value.EventType);
        Assert.Equal("payment.succeeded:pay_123:succeeded", result.Value.EventId);
        Assert.Equal("active", result.Value.Status);
        Assert.Equal(userId, result.Value.UserId);
    }

    [Fact]
    public async Task YooKassaWebhook_WhenPaymentCanceledWithoutMetadata_MapsCanceledEventWithNullPeriod() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""
                {
                  "id": "pay_123",
                  "status": "canceled",
                  "paid": false,
                  "amount": { "value": "299.00", "currency": "RUB" },
                  "payment_method": { "id": "pm_123" },
                  "metadata": {},
                  "created_at": null,
                  "captured_at": null
                }
                """),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            "{\"event\":\"payment.canceled\",\"object\":{\"id\":\"pay_123\"}}",
            signatureHeader: "",
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.NotNull(result.Value);
        Assert.Equal("payment.canceled", result.Value.EventType);
        Assert.Equal("canceled", result.Value.Status);
        Assert.Null(result.Value.CurrentPeriodStartUtc);
        Assert.Null(result.Value.CurrentPeriodEndUtc);
        Assert.Null(result.Value.UserId);
    }

    [Fact]
    public async Task YooKassaWebhook_WhenPlanUnknown_MapsActiveEventWithNullPeriodEnd() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""
                {
                  "id": "pay_123",
                  "status": "succeeded",
                  "paid": true,
                  "amount": { "value": "299.00", "currency": "RUB" },
                  "payment_method": { "id": "pm_123" },
                  "metadata": { "plan": "weekly" },
                  "captured_at": "2026-05-06T00:01:00Z"
                }
                """),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            "{\"event\":\"payment.succeeded\",\"object\":{\"id\":\"pay_123\"}}",
            signatureHeader: "",
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.NotNull(result.Value);
        Assert.Equal("active", result.Value.Status);
        Assert.Equal("weekly", result.Value.Plan);
        Assert.Null(result.Value.CurrentPeriodEndUtc);
    }
}
