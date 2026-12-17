using System.Net;
using System.Text.Json;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Billing;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Options;
using MsOptions = Microsoft.Extensions.Options.Options;

namespace FoodDiary.Modules.Billing.Infrastructure.Tests.Services;

public sealed partial class BillingGatewayTests {
    [Fact]
    public async Task StripeWebhook_WhenPayloadMissing_ReturnsRequiredFailureBeforeSignatureValidation() {
        var gateway = new StripeBillingGateway(MsOptions.Create(new StripeOptions {
            SecretKey = "sk_test",
            WebhookSecret = "whsec_test",
        }));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync("", "signature", CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Validation.Required", result.Error.Code);
    }

    [Fact]
    public async Task StripeWebhook_WhenProviderNotConfigured_ReturnsProviderNotConfiguredBeforePayloadValidation() {
        var gateway = new StripeBillingGateway(MsOptions.Create(new StripeOptions()));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync("", "", CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task StripeWebhook_WhenSignatureMissing_ReturnsRequiredFailure() {
        var gateway = new StripeBillingGateway(MsOptions.Create(new StripeOptions {
            SecretKey = "sk_test",
            WebhookSecret = "whsec_test",
        }));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync("{}", "", CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Validation.Required", result.Error.Code);
        Assert.Contains("signatureHeader", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task StripeReplay_RefreshesTheAgreementAndRejectsChangedCustomer() {
        var start = new DateTimeOffset(2026, 5, 1, 0, 0, 0, TimeSpan.Zero);
        string payload = CreateStripeSubscriptionUpdatedPayload(Guid.NewGuid(), start, start.AddMonths(1));
        StripeBillingGateway gateway = CreateConfiguredStripeWebhookGateway(payload);
        Result<BillingWebhookEventModel?> parsed = await gateway.ParseWebhookEventAsync(
            payload, CreateStripeSignature(payload, "whsec_test"), CancellationToken.None);
        BillingWebhookEventModel observation = Assert.IsType<BillingWebhookEventModel>(parsed.Value);

        Result<BillingWebhookEventModel> refreshed = await CreateConfiguredStripeWebhookGateway(payload)
            .RefreshAsync(observation with { Status = "past_due" }, CancellationToken.None);
        Assert.True(refreshed.IsSuccess);
        Assert.Equal(observation, refreshed.Value);
        Result<BillingWebhookEventModel> mismatch = await CreateConfiguredStripeWebhookGateway(payload).RefreshAsync(
            observation with { ExternalCustomerId = "another" }, CancellationToken.None);
        Assert.True(mismatch.IsFailure);
    }

    [Fact]
    public async Task StripeWebhook_WhenSubscriptionUpdated_MapsSubscriptionEvent() {
        var userId = Guid.NewGuid();
        var currentPeriodStart = new DateTimeOffset(2026, 5, 1, 0, 0, 0, TimeSpan.Zero);
        var currentPeriodEnd = new DateTimeOffset(2026, 6, 1, 0, 0, 0, TimeSpan.Zero);
        string payload = CreateStripeSubscriptionUpdatedPayload(userId, currentPeriodStart, currentPeriodEnd);
        StripeBillingGateway gateway = CreateConfiguredStripeWebhookGateway(payload);

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreateStripeSignature(payload, "whsec_test"),
            CancellationToken.None);

        Assert.True(result.IsSuccess);
        Assert.NotNull(result.Value);
        Assert.Equal("evt_123", result.Value.EventId);
        Assert.Equal("customer.subscription.updated", result.Value.EventType);
        Assert.Equal("cus_123", result.Value.ExternalCustomerId);
        Assert.Equal("sub_123", result.Value.ExternalSubscriptionId);
        Assert.Equal("price_monthly", result.Value.ExternalPriceId);
        Assert.Equal("monthly", result.Value.Plan);
        Assert.Equal("active", result.Value.Status);
        Assert.True(result.Value.CancelAtPeriodEnd);
        Assert.Equal(currentPeriodStart.UtcDateTime, result.Value.CurrentPeriodStartUtc);
        Assert.Equal(currentPeriodEnd.UtcDateTime, result.Value.CurrentPeriodEndUtc);
        Assert.Equal(userId, result.Value.UserId);
        Assert.True(result.Value.IsAuthoritativeSnapshot);
    }

    [Fact]
    public async Task StripeWebhook_WhenSubscriptionCreated_MapsSubscriptionEvent() {
        var userId = Guid.NewGuid();
        var currentPeriodStart = new DateTimeOffset(2026, 5, 1, 0, 0, 0, TimeSpan.Zero);
        var currentPeriodEnd = new DateTimeOffset(2026, 6, 1, 0, 0, 0, TimeSpan.Zero);
        string payload = CreateStripeSubscriptionPayload(
            "customer.subscription.created",
            userId,
            currentPeriodStart,
            currentPeriodEnd,
            priceId: "price_monthly");
        StripeBillingGateway gateway = CreateConfiguredStripeWebhookGateway(payload);

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreateStripeSignature(payload, "whsec_test"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.NotNull(result.Value);
        Assert.Equal("customer.subscription.created", result.Value.EventType);
        Assert.Equal("sub_123", result.Value.ExternalSubscriptionId);
        Assert.Equal("price_monthly", result.Value.ExternalPriceId);
        Assert.Equal("monthly", result.Value.Plan);
        Assert.Equal(userId, result.Value.UserId);
    }

    [Fact]
    public async Task StripeWebhook_WhenSubscriptionDeletedWithYearlyPrice_MapsYearlySubscriptionEvent() {
        var userId = Guid.NewGuid();
        var currentPeriodStart = new DateTimeOffset(2026, 5, 1, 0, 0, 0, TimeSpan.Zero);
        var currentPeriodEnd = new DateTimeOffset(2027, 5, 1, 0, 0, 0, TimeSpan.Zero);
        string payload = CreateStripeSubscriptionPayload(
            "customer.subscription.deleted",
            userId,
            currentPeriodStart,
            currentPeriodEnd,
            priceId: "price_yearly");
        StripeBillingGateway gateway = CreateConfiguredStripeWebhookGateway(payload);

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreateStripeSignature(payload, "whsec_test"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.NotNull(result.Value);
        Assert.Equal("customer.subscription.deleted", result.Value.EventType);
        Assert.Equal("price_yearly", result.Value.ExternalPriceId);
        Assert.Equal("yearly", result.Value.Plan);
        Assert.Equal(currentPeriodStart.UtcDateTime, result.Value.CurrentPeriodStartUtc);
        Assert.Equal(currentPeriodEnd.UtcDateTime, result.Value.CurrentPeriodEndUtc);
        Assert.Equal(userId, result.Value.UserId);
    }

    [Fact]
    public async Task StripeWebhook_WhenPriceIdUnknown_ReturnsValidationFailure() {
        var userId = Guid.NewGuid();
        var currentPeriodStart = new DateTimeOffset(2026, 5, 1, 0, 0, 0, TimeSpan.Zero);
        var currentPeriodEnd = new DateTimeOffset(2026, 6, 1, 0, 0, 0, TimeSpan.Zero);
        string payload = CreateStripeSubscriptionPayload(
            "customer.subscription.updated",
            userId,
            currentPeriodStart,
            currentPeriodEnd,
            priceId: "price_unknown");
        StripeBillingGateway gateway = CreateConfiguredStripeWebhookGateway(payload);

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreateStripeSignature(payload, "whsec_test"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Contains("price", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task StripeWebhook_WhenMetadataMissing_MapsNullUserAndPlanFromPrice() {
        var currentPeriodStart = new DateTimeOffset(2026, 5, 1, 0, 0, 0, TimeSpan.Zero);
        var currentPeriodEnd = new DateTimeOffset(2026, 6, 1, 0, 0, 0, TimeSpan.Zero);
        string payload = JsonSerializer.Serialize(new {
            id = "evt_no_metadata",
            @object = "event",
            api_version = "2026-04-22.dahlia",
            type = "customer.subscription.updated",
            data = new {
                @object = new {
                    id = "sub_123",
                    @object = "subscription",
                    customer = "cus_123",
                    status = "active",
                    cancel_at_period_end = false,
                    items = new {
                        @object = "list",
                        data = new[] {
                            new {
                                id = "si_123",
                                @object = "subscription_item",
                                current_period_start = currentPeriodStart.ToUnixTimeSeconds(),
                                current_period_end = currentPeriodEnd.ToUnixTimeSeconds(),
                                price = new {
                                    id = "price_monthly",
                                    @object = "price",
                                },
                            },
                        },
                    },
                },
            },
        });
        StripeBillingGateway gateway = CreateConfiguredStripeWebhookGateway(payload);

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreateStripeSignature(payload, "whsec_test"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.NotNull(result.Value);
        Assert.Equal("monthly", result.Value.Plan);
        Assert.Null(result.Value.UserId);
    }

    [Fact]
    public async Task StripeWebhook_WhenUnknownEvent_ReturnsNullEvent() {
        string payload = JsonSerializer.Serialize(new {
            id = "evt_ignored",
            @object = "event",
            api_version = "2026-04-22.dahlia",
            type = "invoice.paid",
            data = new {
                @object = new {
                    id = "in_123",
                    @object = "invoice",
                },
            },
        });
        var gateway = new StripeBillingGateway(MsOptions.Create(new StripeOptions {
            SecretKey = "sk_test",
            WebhookSecret = "whsec_test",
        }));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreateStripeSignature(payload, "whsec_test"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Null(result.Value);
    }

    [Fact]
    public async Task StripeWebhook_WhenCheckoutSessionIsNotSubscription_ReturnsNullEvent() {
        string payload = JsonSerializer.Serialize(new {
            id = "evt_checkout",
            @object = "event",
            api_version = "2026-04-22.dahlia",
            type = "checkout.session.completed",
            data = new {
                @object = new {
                    id = "cs_123",
                    @object = "checkout.session",
                    mode = "payment",
                    customer = "cus_123",
                },
            },
        });
        var gateway = new StripeBillingGateway(MsOptions.Create(new StripeOptions {
            SecretKey = "sk_test",
            WebhookSecret = "whsec_test",
        }));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreateStripeSignature(payload, "whsec_test"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Null(result.Value);
    }

    [Fact]
    public async Task StripeWebhook_WhenEventPayloadMalformed_ReturnsValidationFailure() {
        string payload = JsonSerializer.Serialize(new {
            id = "evt_malformed",
            @object = "event",
            type = "customer.subscription.updated",
            data = new {
                @object = new {
                    id = "sub_malformed",
                    @object = "subscription",
                },
            },
        });
        var gateway = new StripeBillingGateway(MsOptions.Create(new StripeOptions {
            SecretKey = "sk_test",
            WebhookSecret = "whsec_test",
        }));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreateStripeSignature(payload, "whsec_test"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
    }

    [Fact]
    public async Task StripeWebhook_WhenCheckoutSessionCompleted_FetchesSubscriptionAndMapsEvent() {
        var userId = Guid.NewGuid();
        DateTimeOffset currentPeriodStart = new(2026, 5, 1, 0, 0, 0, TimeSpan.Zero);
        DateTimeOffset currentPeriodEnd = new(2026, 6, 1, 0, 0, 0, TimeSpan.Zero);
        string payload = CreateStripeCheckoutSessionCompletedPayload(userId);
        RecordingHttpMessageHandler handler = new(new HttpResponseMessage(HttpStatusCode.OK) {
            Content = JsonContent(CreateStripeSubscriptionJson(userId, currentPeriodStart, currentPeriodEnd, "price_monthly")),
        });

        await WithStripeHttpClientAsync(handler, async () => {
            StripeBillingGateway gateway = new(MsOptions.Create(new StripeOptions {
                SecretKey = StripeTestApiKey,
                WebhookSecret = "whsec_test",
                PremiumMonthlyPriceId = "price_monthly",
                PremiumYearlyPriceId = "price_yearly",
            }), CreateStripeClient(handler));

            Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
                payload,
                CreateStripeSignature(payload, "whsec_test"),
                CancellationToken.None).ConfigureAwait(false);

            Assert.True(result.IsSuccess, result.Error.Message);
            Assert.NotNull(result.Value);
            Assert.Equal("evt_checkout_completed", result.Value.EventId);
            Assert.Equal("checkout.session.completed", result.Value.EventType);
            Assert.Equal("cus_123", result.Value.ExternalCustomerId);
            Assert.Equal("sub_123", result.Value.ExternalSubscriptionId);
            Assert.Equal("price_monthly", result.Value.ExternalPriceId);
            Assert.Equal("monthly", result.Value.Plan);
            Assert.Equal(userId, result.Value.UserId);
            Assert.Equal("https://api.stripe.com/v1/subscriptions/sub_123", handler.LastRequest?.RequestUri?.ToString());
        }).ConfigureAwait(true);
    }

    [Fact]
    public async Task StripeWebhook_WhenCheckoutCompletedSubscriptionFetchFails_MapsProviderOperationFailure() {
        var userId = Guid.NewGuid();
        string payload = CreateStripeCheckoutSessionCompletedPayload(userId);
        var handler = new ScriptedHttpMessageHandler(
            new HttpRequestException("sensitive network details"),
            new HttpRequestException("sensitive network details"),
            new HttpRequestException("sensitive network details"),
            new HttpRequestException("sensitive network details"),
            new HttpRequestException("sensitive network details"));
        StripeBillingGateway gateway = CreateConfiguredStripeGateway(handler);

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreateStripeSignature(payload, "whsec_test"),
            CancellationToken.None);

        Assert.Multiple(
            () => Assert.True(result.IsFailure),
            () => Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code),
            () => Assert.DoesNotContain("sensitive network details", result.Error.Message, StringComparison.Ordinal));
    }
}
