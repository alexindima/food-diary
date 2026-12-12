using System.Net;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Billing;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Options;
using MsOptions = Microsoft.Extensions.Options.Options;

namespace FoodDiary.Modules.Billing.Infrastructure.Tests.Services;

public sealed partial class BillingGatewayTests {
    [Fact]
    public async Task StripeCreateCheckoutSession_WhenProviderNotConfigured_ReturnsProviderNotConfigured() {
        var gateway = new StripeBillingGateway(MsOptions.Create(new StripeOptions()));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task StripeCreateCheckoutSession_WithoutExistingCustomer_CreatesCustomerAndCheckoutSession() {
        var userId = Guid.NewGuid();
        RecordingHttpMessageHandler handler = new(
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""{ "id": "cus_new", "object": "customer" }"""),
            },
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""{ "id": "cs_new", "object": "checkout.session", "url": "https://checkout.stripe.test/cs_new" }"""),
            });

        await WithStripeHttpClientAsync(handler, async () => {
            StripeBillingGateway gateway = CreateConfiguredStripeGateway(handler);

            Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
                new BillingCheckoutSessionRequestModel(
                    userId,
                    "buyer@example.com",
                    "monthly",
                    ExistingCustomerId: null,
                    IdempotencyKey: "checkout-request-id"),
                CancellationToken.None).ConfigureAwait(false);

            Assert.True(result.IsSuccess, result.Error.Message);
            Assert.Equal("cs_new", result.Value.SessionId);
            Assert.Equal("https://checkout.stripe.test/cs_new", result.Value.Url);
            Assert.Equal("cus_new", result.Value.CustomerId);
            Assert.Equal("price_monthly", result.Value.PriceId);
            Assert.Equal("monthly", result.Value.Plan);
            Assert.Equal(2, handler.Requests.Count);
            Assert.Equal("https://api.stripe.com/v1/customers", handler.Requests[0].RequestUri?.ToString());
            Assert.Equal("https://api.stripe.com/v1/checkout/sessions", handler.Requests[1].RequestUri?.ToString());
            Assert.Equal("checkout-request-id:customer", handler.Requests[0].Headers.GetValues("Idempotency-Key").Single());
            Assert.Equal("checkout-request-id:session", handler.Requests[1].Headers.GetValues("Idempotency-Key").Single());
            Assert.Contains("email=buyer%40example.com", handler.RequestBodies[0], StringComparison.Ordinal);
            Assert.Contains($"metadata[user_id]={Uri.EscapeDataString(userId.ToString())}", handler.RequestBodies[0], StringComparison.Ordinal);
            Assert.Contains("customer=cus_new", handler.RequestBodies[1], StringComparison.Ordinal);
            Assert.Contains("line_items[0][price]=price_monthly", handler.RequestBodies[1], StringComparison.Ordinal);
        }).ConfigureAwait(true);
    }

    [Fact]
    public async Task StripeCreateCheckoutSession_WithExistingCustomer_CreatesCheckoutSessionOnly() {
        RecordingHttpMessageHandler handler = new(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""{ "id": "cs_existing", "object": "checkout.session", "url": "https://checkout.stripe.test/cs_existing" }"""),
        });

        await WithStripeHttpClientAsync(handler, async () => {
            StripeBillingGateway gateway = CreateConfiguredStripeGateway(handler);

            Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
                new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "yearly", ExistingCustomerId: "cus_existing"),
                CancellationToken.None).ConfigureAwait(false);

            Assert.True(result.IsSuccess, result.Error.Message);
            Assert.Equal("cs_existing", result.Value.SessionId);
            Assert.Equal("cus_existing", result.Value.CustomerId);
            Assert.Equal("price_yearly", result.Value.PriceId);
            HttpRequestMessage request = Assert.Single(handler.Requests);
            Assert.Equal("https://api.stripe.com/v1/checkout/sessions", request.RequestUri?.ToString());
            Assert.Contains("customer=cus_existing", handler.LastRequestBody, StringComparison.Ordinal);
            Assert.Contains("line_items[0][price]=price_yearly", handler.LastRequestBody, StringComparison.Ordinal);
        }).ConfigureAwait(true);
    }

    [Fact]
    public async Task StripeCreateCheckoutSession_WhenCreatedCustomerIdIsMissing_ReturnsProviderOperationFailure() {
        RecordingHttpMessageHandler handler = new(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""{ "id": "", "object": "customer" }"""),
        });

        await WithStripeHttpClientAsync(handler, async () => {
            StripeBillingGateway gateway = CreateConfiguredStripeGateway(handler);

            Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
                new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
                CancellationToken.None).ConfigureAwait(false);

            Assert.True(result.IsFailure);
            Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
            Assert.Contains("customer identifier is missing", result.Error.Message, StringComparison.OrdinalIgnoreCase);
            Assert.Single(handler.Requests);
        }).ConfigureAwait(true);
    }

    [Fact]
    public async Task StripeCreateCheckoutSession_WhenProviderReturnsUnsafeUrl_ReturnsFailure() {
        RecordingHttpMessageHandler handler = new(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""{"id":"cs_unsafe","object":"checkout.session","url":"javascript:alert(1)"}"""),
        });

        await WithStripeHttpClientAsync(handler, async () => {
            StripeBillingGateway gateway = CreateConfiguredStripeGateway(handler);

            Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
                new BillingCheckoutSessionRequestModel(
                    Guid.NewGuid(),
                    "buyer@example.com",
                    "monthly",
                    ExistingCustomerId: "cus_existing"),
                CancellationToken.None).ConfigureAwait(false);

            Assert.True(result.IsFailure);
            Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        }).ConfigureAwait(true);
    }

    [Fact]
    public async Task StripeCreatePortalSession_WhenProviderNotConfigured_ReturnsProviderNotConfigured() {
        var gateway = new StripeBillingGateway(MsOptions.Create(new StripeOptions()));

        Result<BillingPortalSessionModel> result = await gateway.CreatePortalSessionAsync(
            new BillingPortalSessionRequestModel("cus_123"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task StripeCreatePortalSession_WhenConfigured_ReturnsPortalUrl() {
        RecordingHttpMessageHandler handler = new(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent("""{ "id": "bps_123", "object": "billing_portal.session", "url": "https://billing.stripe.test/session" }"""),
        });

        await WithStripeHttpClientAsync(handler, async () => {
            StripeBillingGateway gateway = CreateConfiguredStripeGateway(handler);

            Result<BillingPortalSessionModel> result = await gateway.CreatePortalSessionAsync(
                new BillingPortalSessionRequestModel("cus_123"),
                CancellationToken.None).ConfigureAwait(false);

            Assert.True(result.IsSuccess, result.Error.Message);
            Assert.Equal("https://billing.stripe.test/session", result.Value.Url);
            Assert.NotNull(handler.LastRequest);
            Assert.Equal("https://api.stripe.com/v1/billing_portal/sessions", handler.LastRequest.RequestUri?.ToString());
            Assert.Contains("customer=cus_123", handler.LastRequestBody, StringComparison.Ordinal);
            Assert.Contains("return_url=https%3A%2F%2Fapp.example%2Fportal", handler.LastRequestBody, StringComparison.Ordinal);
        }).ConfigureAwait(true);
    }

    [Fact]
    public async Task StripeCreateCheckoutSession_WhenPlanUnsupported_ThrowsInvalidOperationException() {
        var gateway = new StripeBillingGateway(MsOptions.Create(new StripeOptions {
            SecretKey = "sk_test",
            PremiumMonthlyPriceId = "price_monthly",
            PremiumYearlyPriceId = "price_yearly",
            SuccessUrl = "https://app.example/success",
            CancelUrl = "https://app.example/cancel",
            PortalReturnUrl = "https://app.example/portal",
        }));

        InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            gateway.CreateCheckoutSessionAsync(
                new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "weekly", ExistingCustomerId: "cus_123"),
                CancellationToken.None));

        Assert.Contains("Unsupported billing plan", ex.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void StripePrivatePlanResolvers_MapConfiguredPricesAndBlankPrice() {
        var gateway = new StripeBillingGateway(MsOptions.Create(new StripeOptions {
            SecretKey = "sk_test",
            PremiumMonthlyPriceId = "price_monthly",
            PremiumYearlyPriceId = "price_yearly",
            SuccessUrl = "https://app.example/success",
            CancelUrl = "https://app.example/cancel",
            PortalReturnUrl = "https://app.example/portal",
        }));

        Assert.Equal("price_monthly", InvokePrivate<string>(gateway, "ResolvePriceId", "monthly"));
        Assert.Equal("price_yearly", InvokePrivate<string>(gateway, "ResolvePriceId", "yearly"));
        Assert.Null(InvokePrivate<string?>(gateway, "ResolvePlan", ""));
    }
}
