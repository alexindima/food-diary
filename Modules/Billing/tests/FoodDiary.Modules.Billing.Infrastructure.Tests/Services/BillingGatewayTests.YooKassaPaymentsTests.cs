using FoodDiary.Modules.Billing.Domain.Contracts.ValueObjects.Ids;
using System.Net;
using System.Text;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Billing;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Options;
using MsOptions = Microsoft.Extensions.Options.Options;

namespace FoodDiary.Modules.Billing.Infrastructure.Tests.Services;

public sealed partial class BillingGatewayTests {
    private const string MaximumCheckoutKey = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

    [Theory]
    [InlineData("checkout-request-id", "checkout-request-id")]
    [InlineData(MaximumCheckoutKey, MaximumCheckoutKey)]
    [InlineData("checkout-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "BDF3B5BB592EBA7270256A547AD2461456F9C0D03A42A694F5FBD070AA94276C")]
    [InlineData(MaximumCheckoutKey + "c", "7CEE4B7F05166B45423BC3CCBA4A023950C2160BC1232D884B07868DD53C0AA6")]
    [InlineData(MaximumCheckoutKey + "d", "87AA3356F281A5215E194D2B75C3A4D77868F5536B3C5C4B670889D2F52F8C23")]
    public async Task YooKassaCreateCheckoutSession_SendsPaymentRequestWithIdempotenceKeyAndMapsConfirmationUrl(
        string key, string expectedHeader) {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""
                {
                  "id": "pay_123",
                  "status": "pending",
                  "paid": false,
                  "amount": { "value": "299.00", "currency": "RUB" },
                  "confirmation": { "confirmation_url": "https://checkout.example/pay_123" },
                  "metadata": {},
                  "created_at": "2026-05-06T00:00:00Z"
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
                Currency = "RUB",
                ReturnUrl = "https://app.example/billing/return",
            }));
        var userId = Guid.NewGuid();

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(
                userId,
                "buyer@example.com",
                "monthly",
                ExistingCustomerId: null,
                IdempotencyKey: key),
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("pay_123", result.Value.SessionId);
        Assert.Equal("https://checkout.example/pay_123", result.Value.Url);
        Assert.Equal("299.00", result.Value.PriceId);
        Assert.NotNull(handler.LastRequest);
        Assert.Equal(HttpMethod.Post, handler.LastRequest.Method);
        Assert.Equal("https://api.yookassa.test/v3/payments", handler.LastRequest.RequestUri?.ToString());
        Assert.True(handler.LastRequest.Headers.Contains("Idempotence-Key"));
        Assert.Equal(expectedHeader, handler.LastRequest.Headers.GetValues("Idempotence-Key").Single());
        Assert.Equal("Basic", handler.LastRequest.Headers.Authorization?.Scheme);
        Assert.Contains("\"plan\":\"monthly\"", handler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains(userId.ToString(), handler.LastRequestBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task YooKassaCreateCheckoutSession_WhenProviderNotConfigured_ReturnsFailure() {
        var gateway = new YooKassaBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new YooKassaOptions()));

        Assert.Equal(BillingProviderNames.YooKassa, gateway.Provider);

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task YooKassaCreateCheckoutSession_WhenProviderReturnsError_ReturnsFailure() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.BadRequest) {
            ReasonPhrase = "Bad Request",
            Content = new StringContent("bad payment", Encoding.UTF8, "text/plain"),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Contains("HTTP status 400", result.Error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("bad payment", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task YooKassaCreateCheckoutSession_WhenErrorBodyContainsSensitiveText_DoesNotExposeIt() {
        string providerBody = new string('x', 400) + "\r\nsecret-tail";
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.BadRequest) {
            ReasonPhrase = "Bad Request",
            Content = new StringContent(providerBody, Encoding.UTF8, "text/plain"),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.Multiple(() => {
            Assert.True(result.IsFailure);
            Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
            Assert.DoesNotContain(new string('x', 20), result.Error.Message, StringComparison.Ordinal);
            Assert.DoesNotContain("secret-tail", result.Error.Message, StringComparison.Ordinal);
            Assert.DoesNotContain('\n', result.Error.Message);
            Assert.Contains("HTTP status 400", result.Error.Message, StringComparison.Ordinal);
        });
    }

    [Fact]
    public async Task YooKassaCreateCheckoutSession_WhenResponseBodyExceedsLimit_FailsClosed() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = new ByteArrayContent(new byte[(1024 * 1024) + 1]),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.Multiple(() => {
            Assert.True(result.IsFailure);
            Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
            Assert.Contains("oversized", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        });
    }

    [Fact]
    public async Task YooKassaCreateCheckoutSession_WhenProviderReturnsNullJson_ReturnsEmptyResponseFailure() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("null"),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Contains("empty response", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task YooKassaCreateCheckoutSession_WhenConfirmationUrlMissing_ReturnsFailure() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""
                {
                  "id": "pay_123",
                  "status": "pending",
                  "paid": false,
                  "amount": { "value": "299.00", "currency": "RUB" },
                  "confirmation": { "confirmation_url": "" },
                  "metadata": {},
                  "created_at": "2026-05-06T00:00:00Z"
                }
                """),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Contains("identifier or confirmation URL is invalid", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task YooKassaCreateCheckoutSession_WhenPaymentIdIsMissing_ReturnsFailure() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""
                {
                  "id": "",
                  "status": "pending",
                  "paid": false,
                  "confirmation": { "confirmation_url": "https://checkout.example/payment" }
                }
                """),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
    }

    [Fact]
    public async Task YooKassaCreateCheckoutSession_WithYearlyPlan_UsesYearlyAmount() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""
                {
                  "id": "pay_123",
                  "status": "pending",
                  "paid": false,
                  "amount": { "value": "2990.00", "currency": "RUB" },
                  "confirmation": { "confirmation_url": "https://checkout.example/pay_123" },
                  "metadata": {},
                  "created_at": "2026-05-06T00:00:00Z"
                }
                """),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "yearly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal("2990.00", result.Value.PriceId);
        Assert.Contains("\"value\":\"2990.00\"", handler.LastRequestBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task YooKassaCreateCheckoutSession_WhenPlanUnsupported_ThrowsInvalidOperationException() {
        var gateway = new YooKassaBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(ValidYooKassaOptions()));

        InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            gateway.CreateCheckoutSessionAsync(
                new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "weekly", ExistingCustomerId: null),
                CancellationToken.None));

        Assert.Contains("Unsupported billing plan", ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task YooKassaCreatePortalSession_ReturnsProviderOperationFailure() {
        var gateway = new YooKassaBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingPortalSessionModel> result = await gateway.CreatePortalSessionAsync(
            new BillingPortalSessionRequestModel("customer"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Contains("does not provide", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task YooKassaCreateRecurringPayment_WhenPaymentSucceeded_MapsActiveSubscriptionPeriod() {
        var capturedAt = new DateTime(2026, 5, 6, 10, 0, 0, DateTimeKind.Utc);
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent($$"""
                {
                  "id": "pay_renewal",
                  "status": "succeeded",
                  "paid": true,
                  "amount": { "value": "299.00", "currency": "RUB" },
                  "payment_method": { "id": "pm_123" },
                  "metadata": {},
                  "created_at": "2026-05-06T09:59:00Z",
                  "captured_at": "{{capturedAt:O}}"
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
                Currency = "RUB",
                ReturnUrl = "https://app.example/billing/return",
            }));

        Result<BillingRecurringPaymentModel> result = await gateway.CreateRecurringPaymentAsync(
            new BillingRecurringPaymentRequestModel(Guid.NewGuid(), new BillingSubscriptionId(Guid.NewGuid()), "customer", "pm_123", "monthly", CurrentPeriodEndUtc: new DateTime(2026, 5, 5, 0, 0, 0, DateTimeKind.Utc), IdempotenceKey: "billing-renewal:test"),
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.Equal("pay_renewal", result.Value.PaymentId);
        Assert.Equal("pm_123", result.Value.PaymentMethodId);
        Assert.Equal("active", result.Value.Status);
        Assert.Equal(new DateTime(2026, 5, 5, 0, 0, 0, DateTimeKind.Utc), result.Value.CurrentPeriodStartUtc);
        Assert.Equal(new DateTime(2026, 6, 5, 0, 0, 0, DateTimeKind.Utc), result.Value.CurrentPeriodEndUtc);
        Assert.Equal(299.00m, result.Value.Amount);
        Assert.Equal("RUB", result.Value.Currency);
        Assert.NotNull(handler.LastRequest);
        Assert.Equal("https://api.yookassa.test/v3/payments", handler.LastRequest.RequestUri?.ToString());
        Assert.Equal("billing-renewal:test", handler.LastRequest.Headers.GetValues("Idempotence-Key").Single());
        Assert.Contains("\"renewal\":\"true\"", handler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains("\"payment_method_id\":\"pm_123\"", handler.LastRequestBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task YooKassaCreateRecurringPayment_WhenPaymentIdIsMissing_ReturnsFailure() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""
                {
                  "id": "",
                  "status": "succeeded",
                  "paid": true,
                  "payment_method": { "id": "pm_123" }
                }
                """),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingRecurringPaymentModel> result = await gateway.CreateRecurringPaymentAsync(
            new BillingRecurringPaymentRequestModel(Guid.NewGuid(), new BillingSubscriptionId(Guid.NewGuid()), "customer", "pm_123", "monthly", CurrentPeriodEndUtc: null, IdempotenceKey: "billing-renewal:test"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
    }

    [Fact]
    public async Task YooKassaCreateRecurringPayment_WhenProviderNotConfigured_ReturnsFailure() {
        var gateway = new YooKassaBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new YooKassaOptions()));

        Result<BillingRecurringPaymentModel> result = await gateway.CreateRecurringPaymentAsync(
            new BillingRecurringPaymentRequestModel(Guid.NewGuid(), new BillingSubscriptionId(Guid.NewGuid()), "customer", "pm_123", "monthly", CurrentPeriodEndUtc: null, "renewal"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task YooKassaCreateRecurringPayment_WhenProviderReturnsError_ReturnsFailure() {
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.BadRequest) {
            ReasonPhrase = "Bad Request",
            Content = new StringContent("bad renewal", Encoding.UTF8, "text/plain"),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingRecurringPaymentModel> result = await gateway.CreateRecurringPaymentAsync(
            new BillingRecurringPaymentRequestModel(Guid.NewGuid(), new BillingSubscriptionId(Guid.NewGuid()), "customer", "pm_123", "monthly", CurrentPeriodEndUtc: null, "renewal"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
    }

    [Fact]
    public async Task YooKassaCreateRecurringPayment_WithYearlyPlan_MapsYearlyPeriod() {
        var capturedAt = new DateTime(2026, 5, 6, 10, 0, 0, DateTimeKind.Utc);
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent($$"""
                {
                  "id": "pay_renewal",
                  "status": "succeeded",
                  "paid": true,
                  "amount": { "value": "2990.00", "currency": "RUB" },
                  "payment_method": { "id": "pm_123" },
                  "metadata": {},
                  "captured_at": "{{capturedAt:O}}"
                }
                """),
        });
        var gateway = new YooKassaBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(ValidYooKassaOptions()));

        Result<BillingRecurringPaymentModel> result = await gateway.CreateRecurringPaymentAsync(
            new BillingRecurringPaymentRequestModel(Guid.NewGuid(), new BillingSubscriptionId(Guid.NewGuid()), "customer", "pm_123", "yearly", CurrentPeriodEndUtc: null, "renewal"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal(capturedAt.AddYears(1), result.Value.CurrentPeriodEndUtc);
    }

    [Fact]
    public async Task YooKassaCreateRecurringPayment_WhenPaymentMethodMissing_ReturnsRequiredFailure() {
        var gateway = new YooKassaBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new YooKassaOptions {
                ShopId = "shop",
                SecretKey = "secret",
                ApiBaseUrl = "https://api.yookassa.test/v3",
                PremiumMonthlyAmount = "299",
                PremiumYearlyAmount = "2990",
                Currency = "RUB",
                ReturnUrl = "https://app.example/billing/return",
            }));

        Result<BillingRecurringPaymentModel> result = await gateway.CreateRecurringPaymentAsync(
            new BillingRecurringPaymentRequestModel(Guid.NewGuid(), new BillingSubscriptionId(Guid.NewGuid()), "customer", "", "monthly", CurrentPeriodEndUtc: null, "renewal"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Validation.Required", result.Error.Code);
    }
}
