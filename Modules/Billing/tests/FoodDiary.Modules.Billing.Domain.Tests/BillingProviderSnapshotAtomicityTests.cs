using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class BillingProviderSnapshotAtomicityTests {
    private static readonly DateTime Now = new(2026, 4, 28, 10, 0, 0, DateTimeKind.Utc);

    private static BillingPayment CreateBillingPayment() {
        return BillingPayment.Create(
            UserId.New(),
            billingSubscriptionId: null,
            BillingProviderNames.Stripe,
            "payment_1",
            "customer_1",
            externalSubscriptionId: null,
            externalPaymentMethodId: null,
            externalPriceId: null,
            plan: null,
            "active",
            BillingPaymentKinds.Webhook,
            amount: null,
            currency: null,
            currentPeriodStartUtc: null,
            currentPeriodEndUtc: null,
            webhookEventId: null,
            providerMetadataJson: null);
    }

    [Fact]
    public void BillingSubscription_InvalidSnapshotDoesNotPartiallyMutateState() {
        var subscription = BillingSubscription.CreatePending(
            UserId.New(),
            BillingProviderNames.Stripe,
            "customer_1",
            "price_1",
            "monthly");

        Assert.Throws<ArgumentException>(() => subscription.ApplyProviderSnapshot(
            BillingProviderNames.Paddle,
            "sub_changed",
            "pm_changed",
            "price_changed",
            "annual",
            "active",
            Now.AddDays(2),
            Now.AddDays(1),
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            trialStartUtc: null,
            trialEndUtc: null,
            "evt_1",
            Now));

        Assert.Multiple(
            () => Assert.Equal(BillingProviderNames.Stripe, subscription.Provider),
            () => Assert.Null(subscription.ExternalSubscriptionId),
            () => Assert.Equal("price_1", subscription.ExternalPriceId),
            () => Assert.Equal(BillingSubscription.PendingCheckoutStatus, subscription.Status));
    }

    [Fact]
    public void BillingPayment_InvalidProviderResultDoesNotPartiallyMutateState() {
        BillingPayment payment = CreateBillingPayment();

        Assert.Throws<ArgumentException>(() => payment.ApplyProviderResult(
            billingSubscriptionId: Guid.NewGuid(),
            externalCustomerId: "changed",
            externalSubscriptionId: null,
            externalPaymentMethodId: null,
            externalPriceId: null,
            plan: null,
            status: "active",
            kind: BillingPaymentKinds.Webhook,
            amount: null,
            currency: null,
            currentPeriodStartUtc: Now.AddDays(2),
            currentPeriodEndUtc: Now.AddDays(1),
            webhookEventId: null,
            providerMetadataJson: null));

        Assert.Multiple(
            () => Assert.Null(payment.BillingSubscriptionId),
            () => Assert.Equal("customer_1", payment.ExternalCustomerId),
            () => Assert.Null(payment.CurrentPeriodStartUtc));
    }

    [Theory]
    [InlineData("ready", "completed", null, false)]
    [InlineData("ready", "completed", -1, false)]
    [InlineData("ready", "completed", 0, true)]
    [InlineData("ready", "completed", 1, true)]
    [InlineData("paid", "completed", 0, true)]
    [InlineData("completed", "paid", 1, false)]
    [InlineData("completed", "ready", 1, false)]
    [InlineData("completed", "completed", null, false)]
    [InlineData("completed", "completed", 0, false)]
    [InlineData("completed", "completed", 1, true)]
    [InlineData("pending_approval", "approved", 0, true)]
    [InlineData("pending_approval", "rejected", 0, true)]
    public void PaymentObservation_OrdersByProviderTimeAndKeepsRejectedSnapshotsIntact(
        string original, string next, int? offset, bool accepted) {
        string kind = original is "pending_approval" ? BillingPaymentKinds.Refund : BillingPaymentKinds.Transaction;
        var payment = BillingPayment.CreateWithFinancials(
            UserId.New(), billingSubscriptionId: null, BillingProviderNames.Paddle, "payment_1", "customer",
            "subscription", externalPaymentMethodId: null, "price", "monthly", original, kind,
            BillingPaymentFinancials.FromFields(20m, "USD"), currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            "initial", providerMetadataJson: null, Now);
        DateTime? observed = offset.HasValue ? Now.AddMinutes(offset.Value) : null;
        DateTime? modified = payment.ModifiedOnUtc;

        bool applied = payment.ApplyProviderObservation(
            billingSubscriptionId: null, "customer", "subscription", externalPaymentMethodId: null, "price", "monthly",
            next, kind, BillingPaymentFinancials.FromFields(25m, "USD", tax: 2m), Now, Now.AddMonths(1),
            "updated", providerMetadataJson: null, observed);

        Assert.Equal(accepted, applied);
        Assert.Equal(accepted ? next : original, payment.Status);
        Assert.Equal(accepted ? observed : Now, payment.OccurredAtUtc);
        Assert.Equal(accepted ? "updated" : "initial", payment.WebhookEventId);
        Assert.Equal(accepted ? 25m : 20m, payment.Amount);
        Assert.Equal(accepted ? 2m : null, payment.Tax);
        Assert.Equal(accepted ? Now : null, payment.CurrentPeriodStartUtc);
        if (!accepted) {
            Assert.Equal(modified, payment.ModifiedOnUtc);
        }
    }
}
