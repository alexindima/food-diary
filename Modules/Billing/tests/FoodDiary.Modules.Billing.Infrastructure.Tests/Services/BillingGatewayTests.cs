using System.Reflection;
using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Testing;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Billing;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Options;
using Stripe;
using MsOptions = Microsoft.Extensions.Options.Options;

namespace FoodDiary.Modules.Billing.Infrastructure.Tests.Services;

[ExcludeFromCodeCoverage]
public sealed partial class BillingGatewayTests {
    [Theory]
    [InlineData("https://checkout.example/path", true)]
    [InlineData("http://checkout.example/path", false)]
    [InlineData("javascript:alert(1)", false)]
    [InlineData("/relative", false)]
    [InlineData("https://user:password@checkout.example/path", false)]
    public void BillingUrlValidator_IsAbsoluteHttps_RejectsUnsafeNavigationUrls(string url, bool expected) {
        Assert.Equal(expected, BillingUrlValidator.IsAbsoluteHttps(url));
    }

    private static readonly DateTimeOffset PaddleRecoveryNow = new(2026, 8, 19, 0, 0, 0, TimeSpan.Zero);
    private const string StripeTestApiKey = "stripe-test-api-key";

    [Fact]
    public void ConfigurableAccessor_ReturnsConfiguredProviderIgnoringCaseAndWhitespace() {
        var stripe = new StubBillingGateway(BillingProviderNames.Stripe);
        var paddle = new StubBillingGateway(BillingProviderNames.Paddle);
        var accessor = new ConfigurableBillingProviderGatewayAccessor(
            [stripe, paddle],
            MsOptions.Create(new BillingOptions { Provider = " paddle " }));

        IBillingProviderGateway active = accessor.GetActiveProvider();
        IBillingProviderGateway? byName = accessor.GetProviderOrDefault(" STRIPE ");

        Assert.Same(paddle, active);
        Assert.Same(stripe, byName);
    }

    [Fact]
    public void ConfigurableAccessor_WhenProviderMissing_ThrowsProviderNotConfigured() {
        var accessor = new ConfigurableBillingProviderGatewayAccessor(
            [new StubBillingGateway(BillingProviderNames.Stripe)],
            MsOptions.Create(new BillingOptions { Provider = "Unknown" }));

        InvalidOperationException ex = Assert.Throws<InvalidOperationException>(() => accessor.GetActiveProvider());

        Assert.Contains("not configured", ex.Message, StringComparison.OrdinalIgnoreCase);
    }

    private static string CreatePaddleSignature(string payload, string secret, long? unixTimestamp = null) {
        string timestamp = (unixTimestamp ?? DateTimeOffset.UtcNow.ToUnixTimeSeconds()).ToString(CultureInfo.InvariantCulture);
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
        string hash = Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes($"{timestamp}:{payload}"))).ToLowerInvariant();
        return $"ts={timestamp};h1={hash}";
    }

    private static PaddleBillingGateway CreateConfiguredPaddleWebhookGateway() =>
        new(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new PaddleOptions {
                WebhookSecretKey = "secret",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
            }));

    private static string CreateStripeSignature(string payload, string secret) {
        string timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture);
        using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
        string hash = Convert.ToHexString(hmac.ComputeHash(Encoding.UTF8.GetBytes($"{timestamp}.{payload}"))).ToLowerInvariant();
        return $"t={timestamp},v1={hash}";
    }

    private static StripeBillingGateway CreateConfiguredStripeWebhookGateway(string eventPayload) {
        using var document = JsonDocument.Parse(eventPayload);
        string subscriptionPayload = document.RootElement["data"]["object"].GetRawText();
        var handler = new RecordingHttpMessageHandler(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = new StringContent(subscriptionPayload, Encoding.UTF8, "application/json"),
        });
        return new StripeBillingGateway(
            MsOptions.Create(new StripeOptions {
                SecretKey = "sk_test",
                WebhookSecret = "whsec_test",
                PremiumMonthlyPriceId = "price_monthly",
                PremiumYearlyPriceId = "price_yearly",
            }),
            CreateStripeClient(handler));
    }

    private static string CreateStripeSubscriptionUpdatedPayload(
        Guid userId,
        DateTimeOffset currentPeriodStart,
        DateTimeOffset currentPeriodEnd) =>
        CreateStripeSubscriptionPayload(
            "customer.subscription.updated",
            userId,
            currentPeriodStart,
            currentPeriodEnd,
            "price_monthly");

    private static string CreateStripeSubscriptionPayload(
        string eventType,
        Guid userId,
        DateTimeOffset currentPeriodStart,
        DateTimeOffset currentPeriodEnd,
        string priceId) =>
        JsonSerializer.Serialize(new {
            id = "evt_123",
            @object = "event",
            api_version = "2026-04-22.dahlia",
            type = eventType,
            data = new {
                @object = new {
                    id = "sub_123",
                    @object = "subscription",
                    customer = "cus_123",
                    status = "active",
                    cancel_at_period_end = true,
                    canceled_at = (long?)null,
                    trial_start = (long?)null,
                    trial_end = (long?)null,
                    metadata = new {
                        user_id = userId.ToString(),
                        plan = "monthly",
                    },
                    items = new {
                        @object = "list",
                        data = new[] {
                            new {
                                id = "si_123",
                                @object = "subscription_item",
                                current_period_start = currentPeriodStart.ToUnixTimeSeconds(),
                                current_period_end = currentPeriodEnd.ToUnixTimeSeconds(),
                                price = new {
                                    id = priceId,
                                    @object = "price",
                                },
                            },
                        },
                    },
                },
            },
        });

    private static string CreateStripeCheckoutSessionCompletedPayload(Guid userId) =>
        JsonSerializer.Serialize(new {
            id = "evt_checkout_completed",
            @object = "event",
            api_version = "2026-04-22.dahlia",
            type = "checkout.session.completed",
            data = new {
                @object = new {
                    id = "cs_123",
                    @object = "checkout.session",
                    mode = "subscription",
                    customer = "cus_123",
                    subscription = "sub_123",
                    metadata = new {
                        user_id = userId.ToString(),
                        plan = "monthly",
                    },
                },
            },
        });

    private static string CreateStripeSubscriptionJson(
        Guid userId,
        DateTimeOffset currentPeriodStart,
        DateTimeOffset currentPeriodEnd,
        string priceId) =>
        JsonSerializer.Serialize(new {
            id = "sub_123",
            @object = "subscription",
            customer = "cus_123",
            status = "active",
            cancel_at_period_end = false,
            canceled_at = (long?)null,
            trial_start = (long?)null,
            trial_end = (long?)null,
            metadata = new {
                user_id = userId.ToString(),
                plan = "monthly",
            },
            items = new {
                @object = "list",
                data = new[] {
                    new {
                        id = "si_123",
                        @object = "subscription_item",
                        current_period_start = currentPeriodStart.ToUnixTimeSeconds(),
                        current_period_end = currentPeriodEnd.ToUnixTimeSeconds(),
                        price = new {
                            id = priceId,
                            @object = "price",
                        },
                    },
                },
            },
        });

    private static StripeBillingGateway CreateConfiguredStripeGateway() =>
        new(MsOptions.Create(new StripeOptions {
            SecretKey = StripeTestApiKey,
            WebhookSecret = "whsec_test",
            PremiumMonthlyPriceId = "price_monthly",
            PremiumYearlyPriceId = "price_yearly",
            SuccessUrl = "https://app.example/success",
            CancelUrl = "https://app.example/cancel",
            PortalReturnUrl = "https://app.example/portal",
        }));

    private static StripeBillingGateway CreateConfiguredStripeGateway(HttpMessageHandler handler) =>
        new(
            MsOptions.Create(new StripeOptions {
                SecretKey = StripeTestApiKey,
                WebhookSecret = "whsec_test",
                PremiumMonthlyPriceId = "price_monthly",
                PremiumYearlyPriceId = "price_yearly",
                SuccessUrl = "https://app.example/success",
                CancelUrl = "https://app.example/cancel",
                PortalReturnUrl = "https://app.example/portal",
            }),
            CreateStripeClient(handler));

    private static IStripeClient CreateStripeClient(HttpMessageHandler handler) =>
        new StripeClient(
            StripeTestApiKey,
            httpClient: new SystemNetHttpClient(new HttpClient(handler)));

    private static async Task WithStripeHttpClientAsync(RecordingHttpMessageHandler handler, Func<Task> action) {
        IStripeClient previousClient = StripeConfiguration.StripeClient;
        string? previousApiKey = StripeConfiguration.ApiKey;
        try {
            StripeConfiguration.StripeClient = CreateStripeClient(handler);
            await action().ConfigureAwait(false);
        } finally {
            StripeConfiguration.StripeClient = previousClient;
            StripeConfiguration.ApiKey = previousApiKey;
        }
    }

    private static StringContent JsonContent(string json) =>
        new(json, Encoding.UTF8, "application/json");

    private static HttpResponseMessage EmptyPaddleListResponse() =>
        new(HttpStatusCode.OK) { Content = JsonContent("""{ "data": [] }""") };

    private const string ValidMonthlyItemJson =
        "[{ \"price\": { \"id\": \"pri_monthly\" }, \"quantity\": 1 }]";

    private static string CreateRecoveryCandidateJson(
        Guid userId,
        string id,
        string itemsJson,
        DateTimeOffset? createdAt) {
        string createdAtJson = createdAt.HasValue
            ? $", \"created_at\": \"{createdAt.Value:O}\""
            : string.Empty;
        return $$"""
            {
              "id": "{{id}}",
              "status": "ready",
              "checkout": { "url": "https://checkout.paddle.com/candidate" },
              "items": {{itemsJson}}{{createdAtJson}},
              "custom_data": {
                "user_id": "{{userId}}",
                "plan": "monthly",
                "checkout_reference": "old-request"
              }
            }
            """;
    }

    private static T? InvokePrivate<T>(object instance, string methodName, params object?[] args) {
        MethodInfo method = instance.GetType().GetMethod(
            methodName,
            BindingFlags.Instance | BindingFlags.NonPublic)!;
        return (T?)method.Invoke(instance, args);
    }

    private static YooKassaOptions ValidYooKassaOptions() =>
        new() {
            ShopId = "shop",
            SecretKey = "secret",
            ApiBaseUrl = "https://api.yookassa.test/v3",
            PremiumMonthlyAmount = "299",
            PremiumYearlyAmount = "2990",
            Currency = "RUB",
            ReturnUrl = "https://app.example/billing/return",
        };

    [ExcludeFromCodeCoverage]
    private sealed class StubBillingGateway(string provider) : IBillingProviderGateway {
        public string Provider => provider;
        public Task<Result<BillingCheckoutSessionModel>> CreateCheckoutSessionAsync(BillingCheckoutSessionRequestModel request, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<Result<BillingPortalSessionModel>> CreatePortalSessionAsync(BillingPortalSessionRequestModel request, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<Result<BillingWebhookEventModel?>> ParseWebhookEventAsync(string payload, string signatureHeader, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingHttpMessageHandler : HttpMessageHandler {
        private readonly Queue<HttpResponseMessage> _responses;

        public HttpRequestMessage? LastRequest { get; private set; }
        public string LastRequestBody { get; private set; } = string.Empty;
        public List<HttpRequestMessage> Requests { get; } = [];
        public List<string> RequestBodies { get; } = [];

        public RecordingHttpMessageHandler(params HttpResponseMessage[] responses) {
            _responses = new Queue<HttpResponseMessage>(
                responses.Length == 0
                    ? [new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent("{}") }]
                    : responses);
        }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            LastRequest = request;
            LastRequestBody = request.Content is null
                ? string.Empty
                : await request.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            Requests.Add(request);
            RequestBodies.Add(LastRequestBody);
            return _responses.Count > 1
                ? _responses.Dequeue()
                : _responses.Peek();
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ScriptedHttpMessageHandler(params object[] outcomes) : HttpMessageHandler {
        private readonly Queue<object> _outcomes = new(outcomes);
        public int RequestCount { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) {
            RequestCount++;
            object outcome = _outcomes.Dequeue();
            return outcome is Exception exception
                ? Task.FromException<HttpResponseMessage>(exception)
                : Task.FromResult((HttpResponseMessage)outcome);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class AmbiguousPaddleTransactionHandler(Guid userId, string plan) : HttpMessageHandler {
        public int RequestCount { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            RequestCount++;
            if (RequestCount == 1) {
                return Task.FromResult(EmptyPaddleListResponse());
            }

            if (RequestCount == 2) {
                throw new HttpRequestException("Connection closed after Paddle accepted the request.");
            }

            string checkoutReference = $"{userId:N}:{plan}";
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) {
                Content = JsonContent($$"""
                    {
                      "data": [{
                        "id": "txn_after_timeout",
                        "status": "ready",
                        "checkout": { "url": "https://checkout.paddle.com/txn_after_timeout" },
                        "items": [{ "price": { "id": "pri_monthly" }, "quantity": 1 }],
                        "custom_data": {
                          "user_id": "{{userId}}",
                          "plan": "{{plan}}",
                          "checkout_reference": "{{checkoutReference}}"
                        }
                      }]
                    }
                    """),
            });
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider(DateTimeOffset utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => utcNow;
    }
}
