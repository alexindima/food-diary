using System.Globalization;
using System.Text.Json;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Billing;
using FoodDiary.Modules.Billing.Infrastructure.Providers.Options;
using MsOptions = Microsoft.Extensions.Options.Options;

namespace FoodDiary.Modules.Billing.Infrastructure.Tests.Services;

public sealed partial class BillingGatewayTests {
    [Fact]
    public async Task PaddleWebhook_WithValidSignature_MapsSubscriptionEvent() {
        var userId = Guid.NewGuid();
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_123",
            event_type = "subscription.updated",
            data = new {
                id = "sub_123",
                customer_id = "ctm_123",
                status = "active",
                current_billing_period = new {
                    starts_at = "2026-05-01T00:00:00Z",
                    ends_at = "2026-06-01T00:00:00Z",
                },
                scheduled_change = new {
                    action = "cancel",
                },
                custom_data = new {
                    user_id = userId.ToString(),
                    plan = "monthly",
                },
                items = new[] {
                    new {
                        quantity = 1,
                        price = new { id = "pri_monthly" },
                        trial_dates = new {
                            starts_at = "2026-04-20T00:00:00Z",
                            ends_at = "2026-05-01T00:00:00Z",
                        },
                    },
                },
            },
        });
        var gateway = new PaddleBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new PaddleOptions {
                WebhookSecretKey = "secret",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
            }));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(payload, CreatePaddleSignature(payload, "secret"), CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.NotNull(result.Value);
        Assert.Equal("evt_123", result.Value.EventId);
        Assert.Equal("ctm_123", result.Value.ExternalCustomerId);
        Assert.Equal("sub_123", result.Value.ExternalSubscriptionId);
        Assert.Equal("pri_monthly", result.Value.ExternalPriceId);
        Assert.Equal("monthly", result.Value.Plan);
        Assert.Equal(1, result.Value.Quantity);
        Assert.True(result.Value.CancelAtPeriodEnd);
        Assert.Equal(userId, result.Value.UserId);
    }

    [Fact]
    public async Task PaddleWebhook_WithInvalidSignature_ReturnsValidationFailure() {
        var gateway = new PaddleBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new PaddleOptions {
                WebhookSecretKey = "secret",
                PremiumMonthlyPriceId = "pri_monthly",
                PremiumYearlyPriceId = "pri_yearly",
            }));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync("{\"event_type\":\"subscription.updated\"}", "ts=1;h1=bad", CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
    }

    [Fact]
    public async Task PaddleWebhook_WithStaleValidSignature_ReturnsValidationFailure() {
        const string payload = "{\"event_type\":\"subscription.updated\"}";
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();
        long staleTimestamp = DateTimeOffset.UtcNow.AddMinutes(-10).ToUnixTimeSeconds();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret", staleTimestamp),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Contains("timestamp", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PaddleWebhook_WithCompletedTransaction_MapsFinancialLedgerFields() {
        var userId = Guid.NewGuid();
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_txn_completed",
            event_type = "transaction.completed",
            occurred_at = DateTimeOffset.UtcNow,
            data = new {
                id = "txn_123",
                customer_id = "ctm_123",
                subscription_id = "sub_123",
                status = "completed",
                currency_code = "USD",
                custom_data = new { user_id = userId, plan = "monthly" },
                details = new {
                    totals = new { total = "1299", tax = "199", fee = "115", earnings = "1184" },
                    payout_totals = new { currency_code = "EUR", earnings = "1099" },
                },
                items = new[] { new { quantity = 5, price = new { id = "pri_monthly" } } },
            },
        });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        BillingWebhookEventModel webhookEvent = Assert.IsType<BillingWebhookEventModel>(result.Value);
        Assert.Multiple(
            () => Assert.False(webhookEvent.UpdatesSubscription),
            () => Assert.Equal("txn_123", webhookEvent.ExternalPaymentId),
            () => Assert.Equal(12.99m, webhookEvent.Amount),
            () => Assert.Equal("USD", webhookEvent.Currency),
            () => Assert.Equal(1.99m, webhookEvent.Tax),
            () => Assert.Equal(1.15m, webhookEvent.Fee),
            () => Assert.Equal(11.84m, webhookEvent.Earnings),
            () => Assert.Equal("EUR", webhookEvent.PayoutCurrency),
            () => Assert.Equal(10.99m, webhookEvent.PayoutEarnings),
            () => Assert.Equal(5, webhookEvent.Quantity),
            () => Assert.Equal(userId, webhookEvent.UserId));
    }

    [Fact]
    public async Task PaddleWebhook_WithApprovedRefund_MapsNegativeAdjustment() {
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_adjustment",
            event_type = "adjustment.updated",
            occurred_at = DateTimeOffset.UtcNow,
            data = new {
                id = "adj_123",
                transaction_id = "txn_123",
                customer_id = "ctm_123",
                status = "approved",
                action = "refund",
                currency_code = "USD",
                totals = new { total = "500", tax = "80", fee = "25", earnings = "395" },
                payout_totals = new { currency_code = "EUR", earnings = "365" },
            },
        });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        BillingWebhookEventModel webhookEvent = Assert.IsType<BillingWebhookEventModel>(result.Value);
        Assert.Multiple(
            () => Assert.Equal("adj_123", webhookEvent.ExternalPaymentId),
            () => Assert.Equal("txn_123", webhookEvent.RelatedTransactionId),
            () => Assert.Equal("refund", webhookEvent.FinancialAction),
            () => Assert.Equal(-5m, webhookEvent.Amount),
            () => Assert.Equal(-0.8m, webhookEvent.Tax),
            () => Assert.Equal(-0.25m, webhookEvent.Fee),
            () => Assert.Equal(-3.95m, webhookEvent.Earnings),
            () => Assert.Equal("EUR", webhookEvent.PayoutCurrency),
            () => Assert.Equal(-3.65m, webhookEvent.PayoutEarnings));
    }

    [Fact]
    public async Task PaddleWebhook_WhenDateValueIsMalformed_ReturnsValidationFailure() {
        var userId = Guid.NewGuid();
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_bad_date",
            event_type = "subscription.updated",
            data = new {
                id = "sub_123",
                customer_id = "ctm_123",
                status = "active",
                current_billing_period = new {
                    starts_at = "not-a-real-date",
                    ends_at = "2026-06-01T00:00:00Z",
                },
                custom_data = new {
                    user_id = userId.ToString(),
                    plan = "monthly",
                },
                items = new[] {
                    new {
                        quantity = 1,
                        price = new { id = "pri_monthly" },
                    },
                },
            },
        });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Contains("numeric value", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PaddleWebhook_WithZeroDecimalCurrency_DoesNotDivideMinorUnits() {
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_clp",
            event_type = "transaction.completed",
            occurred_at = DateTimeOffset.UtcNow,
            data = new {
                id = "txn_clp",
                customer_id = "ctm_clp",
                status = "completed",
                currency_code = "CLP",
                custom_data = new { user_id = Guid.NewGuid() },
                details = new { totals = new { total = "1299" } },
            },
        });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Equal(1299m, Assert.IsType<BillingWebhookEventModel>(result.Value).Amount);
    }

    [Fact]
    public async Task PaddleWebhook_WhenPayloadOrSignatureMissing_ReturnsRequiredFailure() {
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> missingPayload = await gateway.ParseWebhookEventAsync("", "ts=1;h1=signature", CancellationToken.None);
        Result<BillingWebhookEventModel?> missingSignature = await gateway.ParseWebhookEventAsync("{}", "", CancellationToken.None);

        Assert.True(missingPayload.IsFailure);
        Assert.Equal("Validation.Required", missingPayload.Error.Code);
        Assert.True(missingSignature.IsFailure);
        Assert.Equal("Validation.Required", missingSignature.Error.Code);
    }

    [Fact]
    public async Task PaddleWebhook_WhenProviderNotConfigured_ReturnsProviderNotConfigured() {
        var gateway = new PaddleBillingGateway(
            new HttpClient(new RecordingHttpMessageHandler()),
            MsOptions.Create(new PaddleOptions()));

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync("{}", "ts=1;h1=signature", CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task PaddleWebhook_WhenSignatureHeaderMalformed_ReturnsValidationFailure() {
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync("{}", "ts=1", CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Contains("malformed", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData("not-a-number")]
    [InlineData("9223372036854775807")]
    public async Task PaddleWebhook_WhenTimestampIsInvalid_ReturnsValidationFailure(string timestamp) {
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            "{}",
            $"ts={timestamp};h1=signature",
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Contains("timestamp is invalid", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PaddleWebhook_WhenCurrentSignatureDoesNotMatch_ReturnsValidationFailure() {
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();
        long timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            "{}",
            string.Create(CultureInfo.InvariantCulture, $"ts={timestamp};h1={new string('0', 64)}"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Contains("signature is invalid", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PaddleWebhook_WhenEventIsNotSupportedBillingEvent_ReturnsNullEvent() {
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_ignored",
            event_type = "product.updated",
            data = new {
                id = "txn_123",
                customer_id = "ctm_123",
            },
        });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(payload, CreatePaddleSignature(payload, "secret"), CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Null(result.Value);
    }

    [Fact]
    public async Task PaddleWebhook_WhenEventTypeIsMissing_ReturnsNullEvent() {
        const string payload = """{"event_type":"","data":{}}""";
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Null(result.Value);
    }

    [Fact]
    public async Task PaddleWebhook_WhenEventTypePropertyIsMissing_ReturnsNullEvent() {
        const string payload = """{}""";
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Null(result.Value);
    }

    [Fact]
    public async Task PaddleWebhook_WhenSupportedEventDataIsMissing_ReturnsValidationFailure() {
        const string payload = """{"event_id":"evt_missing_data","event_type":"subscription.updated"}""";
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Contains("data", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PaddleWebhook_WhenSupportedEventIdentifierIsMissing_ReturnsValidationFailure() {
        const string payload = """{"event_type":"subscription.updated","data":{}}""";
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Contains("identifier", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PaddleWebhook_WhenSubscriptionIdentifiersMissing_ReturnsNullEvent() {
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_missing_ids",
            event_type = "subscription.updated",
            data = new {
                id = "",
                customer_id = "ctm_123",
            },
        });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(payload, CreatePaddleSignature(payload, "secret"), CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Null(result.Value);
    }

    [Theory]
    [InlineData("transaction.completed", "", "txn_123")]
    [InlineData("transaction.completed", "ctm_123", "")]
    [InlineData("adjustment.updated", "ctm_123", "")]
    public async Task PaddleWebhook_WhenFinancialIdentifiersAreMissing_ReturnsNullEvent(
        string eventType,
        string customerId,
        string objectId) {
        string payload = string.Equals(eventType, "transaction.completed", StringComparison.Ordinal)
            ? JsonSerializer.Serialize(new {
                event_id = "evt_missing_financial_ids",
                event_type = eventType,
                data = new { id = objectId, customer_id = customerId },
            })
            : JsonSerializer.Serialize(new {
                event_id = "evt_missing_financial_ids",
                event_type = eventType,
                data = new { id = objectId, transaction_id = "", customer_id = customerId },
            });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Null(result.Value);
    }

    [Fact]
    public async Task PaddleWebhook_WhenApprovedAdjustmentAmountIsMissing_MapsNullAmount() {
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_adjustment_without_amount",
            event_type = "adjustment.updated",
            data = new {
                id = "adj_123",
                transaction_id = "txn_123",
                customer_id = "ctm_123",
                status = "approved",
                action = "refund",
                currency_code = "USD",
            },
        });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.Null(Assert.IsType<BillingWebhookEventModel>(result.Value).Amount);
    }

    [Fact]
    public async Task PaddleWebhook_WhenItemsMissing_ReturnsValidationFailure() {
        var userId = Guid.NewGuid();
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_no_items",
            event_type = "subscription.updated",
            data = new {
                id = "sub_123",
                customer_id = "ctm_123",
                status = "active",
                current_billing_period = new {
                    starts_at = "2026-05-01T00:00:00Z",
                    ends_at = "2026-06-01T00:00:00Z",
                },
                custom_data = new {
                    user_id = userId.ToString(),
                    plan = "monthly",
                },
            },
        });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(payload, CreatePaddleSignature(payload, "secret"), CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Contains("price", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData("null")]
    [InlineData("[]")]
    public async Task PaddleWebhook_WhenItemsAreNotPopulated_ReturnsValidationFailure(string itemsJson) {
        string payload = $$"""
            {
              "event_id": "evt_invalid_items",
              "event_type": "subscription.updated",
              "data": {
                "id": "sub_123",
                "customer_id": "ctm_123",
                "status": "active",
                "items": {{itemsJson}}
              }
            }
            """;
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Contains("price", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PaddleWebhook_WhenPriceIdUnknown_ReturnsValidationFailure() {
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_unknown_price",
            event_type = "subscription.updated",
            data = new {
                id = "sub_123",
                customer_id = "ctm_123",
                status = "active",
                custom_data = new {
                    plan = "custom",
                },
                items = new[] {
                    new {
                        price = new { id = "pri_unknown" },
                    },
                },
            },
        });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(payload, CreatePaddleSignature(payload, "secret"), CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Contains("price", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PaddleWebhook_WhenPayloadMalformed_ReturnsValidationFailure() {
        const string payload = """{ "event_type": "subscription.updated", "data": """;
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(payload, CreatePaddleSignature(payload, "secret"), CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
    }

    [Fact]
    public async Task PaddleWebhook_WhenRootIsNotObject_ReturnsValidationFailure() {
        const string payload = "[]";
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(
            payload,
            CreatePaddleSignature(payload, "secret"),
            CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Contains("JSON object", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task PaddleWebhook_WhenYearlyPriceAndTrialDatesMissing_MapsYearlyPlanAndFallbackTrialEnd() {
        var userId = Guid.NewGuid();
        string payload = JsonSerializer.Serialize(new {
            event_id = "evt_yearly",
            event_type = "subscription.created",
            data = new {
                id = "sub_yearly",
                customer_id = "ctm_yearly",
                status = "trialing",
                next_billed_at = "2026-07-01T00:00:00Z",
                custom_data = new {
                    user_id = userId.ToString(),
                    plan = "ignored-by-price",
                },
                items = new[] {
                    new {
                        price = new { id = "pri_yearly" },
                    },
                },
            },
        });
        PaddleBillingGateway gateway = CreateConfiguredPaddleWebhookGateway();

        Result<BillingWebhookEventModel?> result = await gateway.ParseWebhookEventAsync(payload, CreatePaddleSignature(payload, "secret"), CancellationToken.None);

        Assert.True(result.IsSuccess, result.Error.Message);
        Assert.NotNull(result.Value);
        Assert.Equal("yearly", result.Value.Plan);
        Assert.Equal("pri_yearly", result.Value.ExternalPriceId);
        Assert.Equal(new DateTime(2026, 7, 1, 0, 0, 0, DateTimeKind.Utc), result.Value.TrialEndUtc);
        Assert.Equal(userId, result.Value.UserId);
    }
}
