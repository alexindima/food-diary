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
    public async Task PaddleCreateCheckoutSession_WithExistingCustomer_SendsTransactionAndMapsCheckoutUrl() {
        var handler = new RecordingHttpMessageHandler(
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""
                {
                  "data": {
                    "id": "txn_123",
                    "checkout": { "url": "https://checkout.paddle.com/txn_123" }
                  }
                }
                """),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));
        var userId = Guid.NewGuid();

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(
                userId,
                "buyer@example.com",
                "yearly",
                "ctm_123",
                "checkout-request-id"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal("txn_123", result.Value.SessionId);
        Assert.Equal("https://checkout.paddle.com/txn_123", result.Value.Url);
        Assert.Equal("ctm_123", result.Value.CustomerId);
        Assert.Equal("pri_yearly", result.Value.PriceId);
        Assert.NotNull(handler.LastRequest);
        Assert.Equal(HttpMethod.Post, handler.LastRequest.Method);
        Assert.Equal("https://api.paddle.test/transactions", handler.LastRequest.RequestUri?.ToString());
        Assert.Equal("Bearer", handler.LastRequest.Headers.Authorization?.Scheme);
        Assert.Equal("1", Assert.Single(handler.LastRequest.Headers.GetValues("Paddle-Version")));
        Assert.Contains("\"customer_id\":\"ctm_123\"", handler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains("\"price_id\":\"pri_yearly\"", handler.LastRequestBody, StringComparison.Ordinal);
        Assert.Contains("\"checkout_reference\":\"checkout-request-id\"", handler.LastRequestBody, StringComparison.Ordinal);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenReadyTransactionHasPreviousReference_ReusesItWithoutPost() {
        var userId = Guid.NewGuid();
        const string checkoutReference = "previous-request-id";
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent($$"""
                {
                  "data": [{
                    "id": "txn_recovered",
                    "status": "ready",
                    "checkout": { "url": "https://checkout.paddle.com/txn_recovered" },
                    "items": [{ "price": { "id": "pri_monthly" }, "quantity": 1 }],
                    "created_at": "2026-08-18T23:55:00Z",
                    "custom_data": {
                      "user_id": "{{userId}}",
                      "plan": "monthly",
                      "checkout_reference": "{{checkoutReference}}"
                    }
                  }]
                }
                """),
        });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }),
            new FixedTimeProvider(PaddleRecoveryNow));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(userId, "buyer@example.com", "monthly", "ctm_123", "new-request-id"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal("txn_recovered", result.Value.SessionId);
        Assert.Single(handler.Requests);
        Assert.Equal(HttpMethod.Get, handler.Requests[0].Method);
        Assert.StartsWith("https://api.paddle.test/transactions?", handler.Requests[0].RequestUri?.ToString(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenPostOutcomeIsAmbiguous_RecoversCreatedTransaction() {
        var userId = Guid.NewGuid();
        var handler = new AmbiguousPaddleTransactionHandler(userId, "monthly");
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(userId, "buyer@example.com", "monthly", "ctm_123"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal("txn_after_timeout", result.Value.SessionId);
        Assert.Equal(3, handler.RequestCount);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenMatchingCustomerExists_ReusesCustomer() {
        var userId = Guid.NewGuid();
        var handler = new RecordingHttpMessageHandler(
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent($$"""{ "data": [{ "id": "ctm_recovered", "custom_data": { "user_id": "{{userId}}" } }] }"""),
            },
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""{ "data": { "id": "txn_new", "checkout": { "url": "https://checkout.paddle.com/txn_new" } } }"""),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(
                userId,
                "buyer@example.com",
                "monthly",
                ExistingCustomerId: null,
                IdempotencyKey: "checkout-request-id"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal("ctm_recovered", result.Value.CustomerId);
        Assert.Equal(3, handler.Requests.Count);
        Assert.DoesNotContain(handler.Requests, request =>
            request.Method == HttpMethod.Post &&
            string.Equals(request.RequestUri?.AbsolutePath, "/customers", StringComparison.Ordinal));
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenMatchingCustomerIsOnSecondPage_ReusesCustomer() {
        var userId = Guid.NewGuid();
        var handler = new RecordingHttpMessageHandler(
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""
                    {
                      "data": [],
                      "meta": { "pagination": { "has_more": true, "next": "https://attacker.example/customers?after=cursor" } }
                    }
                    """),
            },
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent($$"""
                    { "data": [{ "id": "ctm_second_page", "custom_data": { "user_id": "{{userId}}" } }] }
                    """),
            },
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""{ "data": { "id": "txn_new", "checkout": { "url": "https://checkout.paddle.com/txn_new" } } }"""),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(userId, "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal("ctm_second_page", result.Value.CustomerId);
        Assert.Equal("api.paddle.test", handler.Requests[1].RequestUri?.Host);
        Assert.Equal("?after=cursor", handler.Requests[1].RequestUri?.Query);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenExactTransactionIsOnSecondPage_ReusesItWithoutPost() {
        var userId = Guid.NewGuid();
        const string checkoutReference = "checkout-request-id";
        var handler = new RecordingHttpMessageHandler(
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""
                    {
                      "data": [],
                      "meta": { "pagination": { "has_more": true, "next": "https://api.paddle.test/transactions?after=cursor" } }
                    }
                    """),
            },
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent($$"""
                    {
                      "data": [{
                        "id": "txn_second_page",
                        "status": "ready",
                        "checkout": { "url": "https://checkout.paddle.com/txn_second_page" },
                        "items": [{ "price": { "id": "pri_monthly" }, "quantity": 1 }],
                        "custom_data": {
                          "user_id": "{{userId}}",
                          "plan": "monthly",
                          "checkout_reference": "{{checkoutReference}}"
                        }
                      }]
                    }
                    """),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(userId, "buyer@example.com", "monthly", "ctm_123", checkoutReference),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal("txn_second_page", result.Value.SessionId);
        Assert.Equal(2, handler.Requests.Count);
        Assert.All(handler.Requests, request => Assert.Equal(HttpMethod.Get, request.Method));
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenPreviousReferenceIsStale_CreatesNewTransaction() {
        var userId = Guid.NewGuid();
        var handler = new RecordingHttpMessageHandler(
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent($$"""
                    {
                      "data": [{
                        "id": "txn_stale",
                        "status": "ready",
                        "checkout": { "url": "https://checkout.paddle.com/txn_stale" },
                        "items": [{ "price": { "id": "pri_monthly" }, "quantity": 1 }],
                        "created_at": "2026-08-18T23:00:00Z",
                        "custom_data": {
                          "user_id": "{{userId}}",
                          "plan": "monthly",
                          "checkout_reference": "old-request"
                        }
                      }]
                    }
                    """),
            },
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""{ "data": { "id": "txn_new", "checkout": { "url": "https://checkout.paddle.com/txn_new" } } }"""),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }),
            new FixedTimeProvider(PaddleRecoveryNow));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(userId, "buyer@example.com", "monthly", "ctm_123", "new-request"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal("txn_new", result.Value.SessionId);
        Assert.Equal(HttpMethod.Post, handler.Requests[1].Method);
    }

    [Theory]
    [InlineData("missing_created_at", false)]
    [InlineData("invalid_items", true)]
    [InlineData("different_price", false)]
    [InlineData("missing_identity", true)]
    public async Task PaddleCreateCheckoutSession_WithNonExactRecoveryCandidate_ValidatesFallback(
        string scenario,
        bool expectedFailure) {
        var userId = Guid.NewGuid();
        string candidate = scenario switch {
            "missing_created_at" => CreateRecoveryCandidateJson(userId, id: "txn_candidate", itemsJson: ValidMonthlyItemJson, createdAt: null),
            "invalid_items" => CreateRecoveryCandidateJson(userId, id: "txn_candidate", itemsJson: "[]", createdAt: PaddleRecoveryNow),
            "different_price" => CreateRecoveryCandidateJson(userId, id: "txn_candidate", itemsJson: "[{ \"price\": { \"id\": \"pri_yearly\" }, \"quantity\": 1 }]", createdAt: PaddleRecoveryNow),
            "missing_identity" => CreateRecoveryCandidateJson(userId, id: "", itemsJson: ValidMonthlyItemJson, createdAt: PaddleRecoveryNow),
            _ => throw new InvalidOperationException($"Unknown scenario: {scenario}"),
        };
        var handler = new RecordingHttpMessageHandler(
            new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent($$"""{ "data": [{{candidate}}] }""") },
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""{ "data": { "id": "txn_new", "checkout": { "url": "https://checkout.paddle.com/txn_new" } } }"""),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }),
            new FixedTimeProvider(PaddleRecoveryNow));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(userId, "buyer@example.com", "monthly", "ctm_123", "new-request"),
            CancellationToken.None);

        Assert.Equal(expectedFailure, result.IsFailure);
        Assert.Equal(expectedFailure ? 1 : 2, handler.Requests.Count);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenExactTransactionUsesOldPrice_FailsClosed() {
        var userId = Guid.NewGuid();
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent($$"""
                {
                  "data": [{
                    "id": "txn_old_price",
                    "status": "ready",
                    "checkout": { "url": "https://checkout.paddle.com/txn_old_price" },
                    "items": [{ "price": { "id": "pri_retired" }, "quantity": 1 }],
                    "custom_data": {
                      "user_id": "{{userId}}",
                      "plan": "monthly",
                      "checkout_reference": "same-request"
                    }
                  }]
                }
                """),
        });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(userId, "buyer@example.com", "monthly", "ctm_123", "same-request"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Single(handler.Requests);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenMatchedCustomerIdIsMissing_FailsWithoutCreatingCustomer() {
        var userId = Guid.NewGuid();
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent(JsonSerializer.Serialize(new {
                data = new[] { new { id = "", custom_data = new { user_id = userId.ToString() } } },
            })),
        });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(userId, "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Single(handler.Requests);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task PaddleCreateCheckoutSession_WhenCustomerRecoveryLookupFails_FailsWithoutCreatingAnything(bool throwNetworkError) {
        object lookupFailure = throwNetworkError
            ? new HttpRequestException("lookup failed")
            : new HttpResponseMessage(HttpStatusCode.BadGateway) { Content = JsonContent("{}") };
        var handler = new ScriptedHttpMessageHandler(lookupFailure);
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Equal(1, handler.RequestCount);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task PaddleCreateCheckoutSession_WhenTransactionRecoveryLookupFails_FailsWithoutCreatingTransaction(
        bool throwNetworkError) {
        object lookupFailure = throwNetworkError
            ? new HttpRequestException("lookup failed")
            : new HttpResponseMessage(HttpStatusCode.BadGateway) { Content = JsonContent("{}") };
        var handler = new ScriptedHttpMessageHandler(lookupFailure);
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", "ctm_123"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Equal(1, handler.RequestCount);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenProviderNotConfigured_ReturnsProviderNotConfigured() {
        var gateway = new PaddleBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new PaddleOptions()));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", "ctm_123"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WithoutExistingCustomer_CreatesCustomerThenTransaction() {
        var handler = new RecordingHttpMessageHandler(
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""{ "data": { "id": "ctm_new" } }"""),
            },
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""
                    {
                      "data": {
                        "id": "txn_new",
                        "checkout": { "url": "https://checkout.paddle.com/txn_new" }
                      }
                    }
                    """),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));
        var userId = Guid.NewGuid();

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(userId, "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal("ctm_new", result.Value.CustomerId);
        Assert.Equal("txn_new", result.Value.SessionId);
        Assert.Equal(4, handler.Requests.Count);
        Assert.StartsWith("https://api.paddle.test/customers?", handler.Requests[0].RequestUri?.ToString(), StringComparison.Ordinal);
        Assert.Equal("https://api.paddle.test/customers", handler.Requests[1].RequestUri?.ToString());
        Assert.StartsWith("https://api.paddle.test/transactions?", handler.Requests[2].RequestUri?.ToString(), StringComparison.Ordinal);
        Assert.Equal("https://api.paddle.test/transactions", handler.Requests[3].RequestUri?.ToString());
        Assert.Contains("\"email\":\"buyer@example.com\"", handler.RequestBodies[1], StringComparison.Ordinal);
        Assert.Contains("\"customer_id\":\"ctm_new\"", handler.RequestBodies[3], StringComparison.Ordinal);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenCustomerCreationFails_ReturnsFailure() {
        var handler = new RecordingHttpMessageHandler(
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.BadRequest) {
                ReasonPhrase = "Bad Request",
                Content = new StringContent("{\"error\":\"invalid customer\"}", Encoding.UTF8, "application/json"),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Equal(2, handler.Requests.Count);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenCreatedCustomerIdIsMissing_ReturnsFailure() {
        var handler = new RecordingHttpMessageHandler(
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent("""{"data":{"id":""}}""") });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", ExistingCustomerId: null),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Equal(2, handler.Requests.Count);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenCheckoutUrlMissing_ReturnsProviderOperationFailure() {
        var handler = new RecordingHttpMessageHandler(
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""{ "data": { "id": "txn_123", "checkout": { "url": "" } } }"""),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", "ctm_123"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Contains("identifier or checkout URL is invalid", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenTransactionIdIsMissing_ReturnsProviderOperationFailure() {
        var handler = new RecordingHttpMessageHandler(
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""{"data":{"id":"","checkout":{"url":"https://checkout.paddle.com/txn"}}}"""),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", "ctm_123"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenPaddleReturnsEmptyEnvelope_ReturnsProviderOperationFailure() {
        var handler = new RecordingHttpMessageHandler(
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent("""{ "data": null }"""),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", "ctm_123"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Contains("empty response", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenProviderReturnsError_MapsProviderOperationFailure() {
        var handler = new RecordingHttpMessageHandler(
            EmptyPaddleListResponse(),
            new HttpResponseMessage(HttpStatusCode.BadRequest) {
                ReasonPhrase = "Bad Request",
                Content = new StringContent("{\"error\":\"invalid customer\"}", Encoding.UTF8, "application/json"),
            });
        var gateway = new PaddleBillingGateway(
            new HttpClient(handler),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        Result<BillingCheckoutSessionModel> result = await gateway.CreateCheckoutSessionAsync(
            new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "monthly", "ctm_bad"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Contains("HTTP status 400", result.Error.Message, StringComparison.Ordinal);
        Assert.DoesNotContain("invalid customer", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task PaddleCreateCheckoutSession_WhenPlanUnsupported_ThrowsInvalidOperationException() {
        var gateway = new PaddleBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new PaddleOptions {
                ApiKey = "paddle-api-key",
                ApiBaseUrl = "https://api.paddle.test",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
                CheckoutUrl = "https://app.example/billing/paddle",
            }));

        InvalidOperationException ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            gateway.CreateCheckoutSessionAsync(
                new BillingCheckoutSessionRequestModel(Guid.NewGuid(), "buyer@example.com", "weekly", "ctm_123"),
                CancellationToken.None));

        Assert.Contains("Unsupported billing plan", ex.Message, StringComparison.Ordinal);
    }
}
