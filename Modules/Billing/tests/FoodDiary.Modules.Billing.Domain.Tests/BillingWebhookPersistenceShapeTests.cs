using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.Enums;

namespace FoodDiary.Modules.Billing.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class BillingWebhookPersistenceShapeTests {
    [Fact]
    public void CreateProcessed_PreservesProviderIdentityWithoutRetainingPayloadOrSchedulingRetry() {
        DateTime processedAt = new(2026, 5, 17, 11, 30, 0, DateTimeKind.Utc);

        var webhookEvent = BillingWebhookEvent.CreateProcessed(
            BillingProviderNames.YooKassa,
            eventId: "evt",
            eventType: "payment.succeeded",
            externalObjectId: "payment",
            processedAtUtc: processedAt,
            payloadJson: "{}");

        Assert.Multiple(
            () => Assert.NotEqual(Guid.Empty, webhookEvent.Id),
            () => Assert.Equal(webhookEvent.Id, webhookEvent.TypedId.Value),
            () => Assert.Equal(BillingProviderNames.YooKassa, webhookEvent.Provider),
            () => Assert.Equal("evt", webhookEvent.EventId),
            () => Assert.Equal("payment.succeeded", webhookEvent.EventType),
            () => Assert.Equal("payment", webhookEvent.ExternalObjectId),
            () => Assert.Equal(processedAt, webhookEvent.ReceivedAtUtc),
            () => Assert.Equal(processedAt, webhookEvent.ProcessedAtUtc),
            () => Assert.Equal(BillingWebhookProcessingState.Processed, webhookEvent.ProcessingState),
            () => Assert.Null(webhookEvent.PayloadJson),
            () => Assert.Null(webhookEvent.ParsedEventJson),
            () => Assert.Null(webhookEvent.ErrorMessage),
            () => Assert.Equal(0, webhookEvent.AttemptCount),
            () => Assert.Null(webhookEvent.NextAttemptAtUtc),
            () => Assert.False(webhookEvent.CanProcessAt(processedAt.AddDays(1))));
    }
}
