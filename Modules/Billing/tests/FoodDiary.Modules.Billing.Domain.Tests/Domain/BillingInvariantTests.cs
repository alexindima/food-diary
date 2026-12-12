using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Domain.Tests.Domain;

[ExcludeFromCodeCoverage]
public sealed class BillingInvariantTests {
    private static readonly UserId UserId = UserId.New();
    private static readonly DateTime Now = new(2026, 4, 28, 10, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData("active", null, true)]
    [InlineData("past_due", null, false)]
    [InlineData("past_due", -1, false)]
    [InlineData("past_due", 0, false)]
    [InlineData("past_due", 1, true)]
    [InlineData(" PAST_DUE ", 1, true)]
    [InlineData("trialing", null, false)]
    [InlineData("trialing", 0, false)]
    [InlineData("trialing", 1, true)]
    [InlineData("canceled", 1, false)]
    [InlineData(null, 1, false)]
    public void PremiumAccess_RequiresUnexpiredPeriodForTrialAndPastDue(string? status, int? endOffsetTicks, bool expected) {
        DateTime? end = endOffsetTicks.HasValue ? Now.AddTicks(endOffsetTicks.Value) : null;
        Assert.Equal(expected, BillingPremiumAccessPolicy.GrantsPremiumAccess(status, end, Now));
    }

    [Theory]
    [InlineData("active", BillingProviderNames.TelegramStars, null, false)]
    [InlineData("active", "telegramstars", 0, false)]
    [InlineData("active", BillingProviderNames.TelegramStars, 1, true)]
    [InlineData("refunded", BillingProviderNames.TelegramStars, 1, false)]
    [InlineData("active", BillingProviderNames.Paddle, -1, true)]
    public void PremiumAccess_RespectsProviderAndStatus(string status, string provider, int? endOffsetTicks, bool expected) {
        DateTime? end = endOffsetTicks.HasValue ? Now.AddTicks(endOffsetTicks.Value) : null;

        Assert.Equal(expected, BillingPremiumAccessPolicy.GrantsPremiumAccess(status, end, Now, provider));
    }

    [Theory]
    [InlineData("active", "telegramstars", true)]
    [InlineData("active", BillingProviderNames.Paddle, false)]
    [InlineData(" PAST_DUE ", BillingProviderNames.Stripe, true)]
    [InlineData("trialing", BillingProviderNames.Stripe, true)]
    [InlineData(null, BillingProviderNames.TelegramStars, false)]
    public void PremiumAccess_RoleEndReflectsOnlyTimeBoundStatuses(string? status, string provider, bool timeBound) {
        DateTime end = Now.AddDays(1);

        Assert.Equal(timeBound ? end : null, BillingPremiumAccessPolicy.GetRoleEndUtc(status, end, provider));
    }

    private static BillingSubscription CreatePendingSubscription() {
        return BillingSubscription.CreatePending(
            UserId,
            BillingProviderNames.Stripe,
            "customer_1",
            "price_monthly",
            "monthly");
    }

    [Fact]
    public void BillingWebhookEvent_CreateProcessed_NormalizesValuesAndSetsProcessedStatus() {
        var processedAtLocal = new DateTime(2026, 4, 28, 12, 0, 0, DateTimeKind.Local);

        var webhookEvent = BillingWebhookEvent.CreateProcessed(
            provider: " STRIPE ",
            eventId: " evt_1 ",
            eventType: " subscription.updated ",
            externalObjectId: " sub_1 ",
            processedAtLocal,
            payloadJson: " {\"id\":\"evt_1\"} ");

        Assert.Multiple(
            () => Assert.NotEqual(Guid.Empty, webhookEvent.Id),
            () => Assert.Equal(BillingProviderNames.Stripe, webhookEvent.Provider),
            () => Assert.Equal("evt_1", webhookEvent.EventId),
            () => Assert.Equal("subscription.updated", webhookEvent.EventType),
            () => Assert.Equal("sub_1", webhookEvent.ExternalObjectId),
            () => Assert.Equal("processed", webhookEvent.Status),
            () => Assert.Equal(processedAtLocal.ToUniversalTime(), webhookEvent.ProcessedAtUtc),
            () => Assert.Null(webhookEvent.PayloadJson),
            () => Assert.Null(webhookEvent.ErrorMessage),
            () => Assert.Equal(processedAtLocal.ToUniversalTime(), webhookEvent.CreatedOnUtc));
    }

    [Fact]
    public void BillingWebhookEvent_CreateProcessed_WithBlankOptionalValues_StoresNulls() {
        var webhookEvent = BillingWebhookEvent.CreateProcessed(
            BillingProviderNames.Paddle,
            "evt_1",
            "subscription.updated",
            externalObjectId: " ",
            Now,
            payloadJson: " ");

        Assert.Multiple(
            () => Assert.Equal(BillingProviderNames.Paddle, webhookEvent.Provider),
            () => Assert.Null(webhookEvent.ExternalObjectId),
            () => Assert.Null(webhookEvent.PayloadJson));
    }

    [Fact]
    public void BillingWebhookEvent_CreateProcessed_WithInvalidValues_Throws() {
        Assert.Throws<ArgumentException>(() =>
            BillingWebhookEvent.CreateProcessed("unknown", "evt_1", "type", externalObjectId: null, Now, payloadJson: null));
        Assert.Throws<ArgumentException>(() =>
            BillingWebhookEvent.CreateProcessed(BillingProviderNames.Stripe, " ", "type", externalObjectId: null, Now, payloadJson: null));
        Assert.Throws<ArgumentException>(() =>
            BillingWebhookEvent.CreateProcessed(BillingProviderNames.Stripe, "evt_1", " ", externalObjectId: null, Now, payloadJson: null));
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            BillingWebhookEvent.CreateProcessed(BillingProviderNames.Stripe, "evt_1", "type", externalObjectId: null, new DateTime(2026, 4, 28), payloadJson: null));
    }

    [Fact]
    public void BillingSubscription_CreatePending_NormalizesValuesAndSetsStatus() {
        var subscription = BillingSubscription.CreatePending(
            UserId,
            " PADDLE ",
            " customer_1 ",
            " price_1 ",
            " monthly ");

        Assert.Multiple(
            () => Assert.NotEqual(Guid.Empty, subscription.Id),
            () => Assert.Equal(BillingProviderNames.Paddle, subscription.Provider),
            () => Assert.Equal("customer_1", subscription.ExternalCustomerId),
            () => Assert.Equal("price_1", subscription.ExternalPriceId),
            () => Assert.Equal("monthly", subscription.Plan),
            () => Assert.Equal(BillingSubscription.PendingCheckoutStatus, subscription.Status),
            () => Assert.NotEqual(default, subscription.CreatedOnUtc));
    }

    [Fact]
    public void BillingSubscription_CreatePending_WithBlankOptionalValues_StoresNulls() {
        var subscription = BillingSubscription.CreatePending(UserId, BillingProviderNames.Stripe, "customer_1", " ", " ");

        Assert.Null(subscription.ExternalPriceId);
        Assert.Null(subscription.Plan);
    }

    [Fact]
    public void BillingSubscription_CreatePending_WithInvalidValues_Throws() {
        Assert.Throws<ArgumentException>(() =>
            BillingSubscription.CreatePending(UserId.Empty, BillingProviderNames.Stripe, "customer_1", externalPriceId: null, plan: null));
        Assert.Throws<ArgumentException>(() =>
            BillingSubscription.CreatePending(UserId, "unknown", "customer_1", externalPriceId: null, plan: null));
        Assert.Throws<ArgumentException>(() =>
            BillingSubscription.CreatePending(UserId, BillingProviderNames.Stripe, " ", externalPriceId: null, plan: null));
    }

    [Fact]
    public void BillingSubscription_UpdateCheckoutContext_NormalizesAndSetsModified() {
        BillingSubscription subscription = CreatePendingSubscription();

        subscription.UpdateCheckoutContext(" yookassa ", " customer_2 ", " price_2 ", " annual ");

        Assert.Multiple(
            () => Assert.Equal(BillingProviderNames.YooKassa, subscription.Provider),
            () => Assert.Equal("customer_2", subscription.ExternalCustomerId),
            () => Assert.Equal("price_2", subscription.ExternalPriceId),
            () => Assert.Equal("annual", subscription.Plan));
        Assert.NotNull(subscription.ModifiedOnUtc);
    }

    [Fact]
    public void BillingSubscription_ActiveSnapshot_SchedulesNextBillingAttemptAtPeriodEnd() {
        var subscription = BillingSubscription.CreatePending(
            UserId,
            BillingProviderNames.YooKassa,
            "customer_1",
            "price_monthly",
            "monthly");

        subscription.ApplyProviderSnapshot(
            BillingProviderNames.YooKassa,
            "payment_1",
            "pm_1",
            "price_monthly",
            "monthly",
            "active",
            Now,
            Now.AddMonths(1),
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            trialStartUtc: null,
            trialEndUtc: null,
            "evt_1",
            Now,
            "{\"provider\":\"yookassa\"}");

        Assert.Multiple(
            () => Assert.Equal(Now.AddMonths(1), subscription.NextBillingAttemptUtc),
            () => Assert.Equal("pm_1", subscription.ExternalPaymentMethodId),
            () => Assert.Equal("{\"provider\":\"yookassa\"}", subscription.ProviderMetadataJson));
    }

    [Fact]
    public void BillingSubscription_NonWebhookSnapshot_PreservesWebhookOrderingWatermark() {
        BillingSubscription subscription = CreatePendingSubscription();
        DateTime webhookOccurredAtUtc = Now.AddMinutes(-1);
        subscription.ApplyProviderSnapshot(
            BillingProviderNames.YooKassa,
            "payment_1",
            "pm_1",
            "price_monthly",
            "monthly",
            "active",
            Now,
            Now.AddMonths(1),
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            trialStartUtc: null,
            trialEndUtc: null,
            "evt_webhook",
            Now,
            webhookOccurredAtUtc: webhookOccurredAtUtc);

        subscription.ApplyProviderSnapshot(
            BillingProviderNames.YooKassa,
            "payment_2",
            "pm_1",
            "price_monthly",
            "monthly",
            "active",
            Now.AddMonths(1),
            Now.AddMonths(2),
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            trialStartUtc: null,
            trialEndUtc: null,
            "evt_renewal",
            Now.AddMonths(1));

        Assert.Equal(webhookOccurredAtUtc, subscription.LastWebhookOccurredAtUtc);
    }

    [Fact]
    public void BillingSubscription_CancelAtPeriodEnd_DoesNotScheduleNextBillingAttempt() {
        var subscription = BillingSubscription.CreatePending(
            UserId,
            BillingProviderNames.Paddle,
            "customer_1",
            "price_monthly",
            "monthly");

        subscription.ApplyProviderSnapshot(
            BillingProviderNames.Paddle,
            "sub_1",
            "pm_1",
            "price_monthly",
            "monthly",
            "active",
            Now,
            Now.AddMonths(1),
            cancelAtPeriodEnd: true,
            canceledAtUtc: null,
            trialStartUtc: null,
            trialEndUtc: null,
            "evt_1",
            Now);

        Assert.Null(subscription.NextBillingAttemptUtc);
    }

    [Theory]
    [InlineData("trialing")]
    [InlineData("past_due")]
    public void BillingSubscription_Snapshot_WithRenewableStatuses_SchedulesNextBillingAttempt(string status) {
        BillingSubscription subscription = CreatePendingSubscription();

        subscription.ApplyProviderSnapshot(
            BillingProviderNames.Stripe,
            "sub_1",
            externalPaymentMethodId: null,
            "price_monthly",
            "monthly",
            status,
            Now,
            Now.AddMonths(1),
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            Now,
            Now.AddDays(7),
            "evt_1",
            Now,
            " {} ");

        Assert.Multiple(
            () => Assert.Equal(Now.AddMonths(1), subscription.NextBillingAttemptUtc),
            () => Assert.Equal(Now, subscription.TrialStartUtc),
            () => Assert.Equal(Now.AddDays(7), subscription.TrialEndUtc),
            () => Assert.Equal("{}", subscription.ProviderMetadataJson),
            () => Assert.Equal(Now, subscription.LastSyncedAtUtc),
            () => Assert.Equal(Now, subscription.ModifiedOnUtc));
    }

    [Fact]
    public void BillingSubscription_Snapshot_WithNonRenewableStatus_DoesNotScheduleNextBillingAttempt() {
        BillingSubscription subscription = CreatePendingSubscription();

        subscription.ApplyProviderSnapshot(
            BillingProviderNames.Stripe,
            externalSubscriptionId: null,
            externalPaymentMethodId: null,
            externalPriceId: null,
            plan: null,
            "canceled",
            currentPeriodStartUtc: null,
            Now.AddMonths(1),
            cancelAtPeriodEnd: false,
            Now,
            trialStartUtc: null,
            trialEndUtc: null,
            "evt_1",
            Now);

        Assert.Null(subscription.NextBillingAttemptUtc);
        Assert.Equal(Now, subscription.CanceledAtUtc);
    }

    [Fact]
    public void BillingSubscription_Snapshot_WithInvalidTimestamps_Throws() {
        BillingSubscription subscription = CreatePendingSubscription();

        Assert.Throws<ArgumentOutOfRangeException>(() => subscription.ApplyProviderSnapshot(
            BillingProviderNames.Stripe,
            externalSubscriptionId: null,
            externalPaymentMethodId: null,
            externalPriceId: null,
            plan: null,
            "active",
            new DateTime(2026, 4, 28),
            currentPeriodEndUtc: null,
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            trialStartUtc: null,
            trialEndUtc: null,
            "evt_1",
            Now));
        Assert.Throws<ArgumentOutOfRangeException>(() => subscription.ApplyProviderSnapshot(
            BillingProviderNames.Stripe,
            externalSubscriptionId: null,
            externalPaymentMethodId: null,
            externalPriceId: null,
            plan: null,
            "active",
            currentPeriodStartUtc: null,
            currentPeriodEndUtc: null,
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            trialStartUtc: null,
            trialEndUtc: null,
            "evt_1",
            new DateTime(2026, 4, 28)));
    }

    [Fact]
    public void BillingSubscription_MarkPremiumRoleManagedByBilling_IsIdempotent() {
        BillingSubscription subscription = CreatePendingSubscription();

        subscription.MarkPremiumRoleManagedByBilling(value: false, Now);
        Assert.Null(subscription.ModifiedOnUtc);

        subscription.MarkPremiumRoleManagedByBilling(value: true, Now);
        Assert.True(subscription.PremiumRoleManagedByBilling);
        Assert.Equal(Now, subscription.ModifiedOnUtc);
    }

    [Fact]
    public void BillingSubscription_MarkPremiumRoleManagedByBilling_WithUnspecifiedTimestamp_Throws() {
        BillingSubscription subscription = CreatePendingSubscription();

        Assert.Throws<ArgumentOutOfRangeException>(() =>
            subscription.MarkPremiumRoleManagedByBilling(value: true, new DateTime(2026, 4, 28)));
    }

    [Fact]
    public void BillingSubscription_MarkRenewalFailed_StoresPastDueState() {
        BillingSubscription subscription = CreatePendingSubscription();

        subscription.MarkRenewalFailed(Now.AddDays(1), " evt_failed ", Now, " {\"retry\":true} ");

        Assert.Multiple(
            () => Assert.Equal("past_due", subscription.Status),
            () => Assert.Equal(Now.AddDays(1), subscription.NextBillingAttemptUtc),
            () => Assert.Equal("evt_failed", subscription.LastWebhookEventId),
            () => Assert.Equal(Now, subscription.LastSyncedAtUtc),
            () => Assert.Equal("{\"retry\":true}", subscription.ProviderMetadataJson),
            () => Assert.Equal(Now, subscription.ModifiedOnUtc));
    }

    [Fact]
    public void BillingSubscription_MarkRenewalSkippedForInaccessibleUser_StoresCanceledState() {
        BillingSubscription subscription = CreatePendingSubscription();

        subscription.MarkRenewalSkippedForInaccessibleUser(" evt_skipped ", Now, " {\"reason\":\"deleted\"} ");

        Assert.Multiple(
            () => Assert.Equal("canceled", subscription.Status),
            () => Assert.False(subscription.CancelAtPeriodEnd),
            () => Assert.Equal(Now, subscription.CanceledAtUtc),
            () => Assert.Null(subscription.NextBillingAttemptUtc),
            () => Assert.Equal("evt_skipped", subscription.LastWebhookEventId),
            () => Assert.Equal(Now, subscription.LastSyncedAtUtc),
            () => Assert.Equal("{\"reason\":\"deleted\"}", subscription.ProviderMetadataJson));
    }

    [Fact]
    public void BillingPayment_Create_PreservesProviderIdentifiersAndAuditFields() {
        var payment = BillingPayment.Create(
            UserId,
            Guid.NewGuid(),
            " yookassa ",
            " payment_1 ",
            " customer_1 ",
            " subscription_1 ",
            " pm_1 ",
            " price_monthly ",
            " monthly ",
            " active ",
            BillingPaymentKinds.Webhook,
            7.99m,
            " USD ",
            Now,
            Now.AddMonths(1),
            " evt_1 ",
            "{\"object\":\"payment\"}");

        Assert.Multiple(
            () => Assert.Equal(BillingProviderNames.YooKassa, payment.Provider),
            () => Assert.Equal("payment_1", payment.ExternalPaymentId),
            () => Assert.Equal("customer_1", payment.ExternalCustomerId),
            () => Assert.Equal("subscription_1", payment.ExternalSubscriptionId),
            () => Assert.Equal("pm_1", payment.ExternalPaymentMethodId),
            () => Assert.Equal("price_monthly", payment.ExternalPriceId),
            () => Assert.Equal("monthly", payment.Plan),
            () => Assert.Equal("active", payment.Status),
            () => Assert.Equal(7.99m, payment.Amount),
            () => Assert.Equal("USD", payment.Currency),
            () => Assert.Equal("evt_1", payment.WebhookEventId),
            () => Assert.Equal("{\"object\":\"payment\"}", payment.ProviderMetadataJson));
    }

    [Fact]
    public void BillingPayment_Create_WithPaddleProvider_NormalizesProviderName() {
        var payment = BillingPayment.Create(
            UserId,
            billingSubscriptionId: null,
            " PADDLE ",
            " payment_1 ",
            externalCustomerId: null,
            externalSubscriptionId: null,
            externalPaymentMethodId: null,
            externalPriceId: null,
            plan: null,
            status: "active",
            kind: BillingPaymentKinds.Webhook,
            amount: null,
            currency: null,
            currentPeriodStartUtc: null,
            currentPeriodEndUtc: null,
            webhookEventId: null,
            providerMetadataJson: null);

        Assert.Equal(BillingProviderNames.Paddle, payment.Provider);
    }

    [Fact]
    public void BillingPayment_Create_WithBlankOptionalValues_StoresNulls() {
        var payment = BillingPayment.Create(
            UserId,
            billingSubscriptionId: null,
            BillingProviderNames.Stripe,
            "payment_1",
            externalCustomerId: " ",
            externalSubscriptionId: null,
            externalPaymentMethodId: " ",
            externalPriceId: " ",
            plan: " ",
            status: "active",
            kind: BillingPaymentKinds.Webhook,
            amount: null,
            currency: " ",
            currentPeriodStartUtc: null,
            currentPeriodEndUtc: null,
            webhookEventId: " ",
            providerMetadataJson: " ");

        Assert.Multiple(
            () => Assert.Null(payment.BillingSubscriptionId),
            () => Assert.Null(payment.ExternalCustomerId),
            () => Assert.Null(payment.ExternalSubscriptionId),
            () => Assert.Null(payment.ExternalPaymentMethodId),
            () => Assert.Null(payment.ExternalPriceId),
            () => Assert.Null(payment.Plan),
            () => Assert.Null(payment.Amount),
            () => Assert.Null(payment.Currency),
            () => Assert.Null(payment.CurrentPeriodStartUtc),
            () => Assert.Null(payment.CurrentPeriodEndUtc),
            () => Assert.Null(payment.WebhookEventId),
            () => Assert.Null(payment.ProviderMetadataJson));
    }

    [Fact]
    public void BillingPayment_Create_WithInvalidValues_Throws() {
        Assert.Throws<ArgumentException>(() =>
            BillingPayment.Create(UserId.Empty, billingSubscriptionId: null, BillingProviderNames.Stripe, "payment_1", externalCustomerId: null, externalSubscriptionId: null, externalPaymentMethodId: null, externalPriceId: null, plan: null, "active", BillingPaymentKinds.Webhook, amount: null, currency: null, currentPeriodStartUtc: null, currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null));
        Assert.Throws<ArgumentException>(() =>
            BillingPayment.Create(UserId, billingSubscriptionId: null, "unknown", "payment_1", externalCustomerId: null, externalSubscriptionId: null, externalPaymentMethodId: null, externalPriceId: null, plan: null, "active", BillingPaymentKinds.Webhook, amount: null, currency: null, currentPeriodStartUtc: null, currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null));
        Assert.Throws<ArgumentException>(() =>
            BillingPayment.Create(UserId, billingSubscriptionId: null, BillingProviderNames.Stripe, " ", externalCustomerId: null, externalSubscriptionId: null, externalPaymentMethodId: null, externalPriceId: null, plan: null, "active", BillingPaymentKinds.Webhook, amount: null, currency: null, currentPeriodStartUtc: null, currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null));
        Assert.Throws<ArgumentException>(() =>
            BillingPayment.Create(UserId, billingSubscriptionId: null, BillingProviderNames.Stripe, "payment_1", externalCustomerId: null, externalSubscriptionId: null, externalPaymentMethodId: null, externalPriceId: null, plan: null, " ", BillingPaymentKinds.Webhook, amount: null, currency: null, currentPeriodStartUtc: null, currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null));
        Assert.Throws<ArgumentException>(() =>
            BillingPayment.Create(UserId, billingSubscriptionId: null, BillingProviderNames.Stripe, "payment_1", externalCustomerId: null, externalSubscriptionId: null, externalPaymentMethodId: null, externalPriceId: null, plan: null, "active", " ", amount: null, currency: null, currentPeriodStartUtc: null, currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null));
        Assert.Throws<ArgumentOutOfRangeException>(() =>
            BillingPayment.Create(UserId, billingSubscriptionId: null, BillingProviderNames.Stripe, "payment_1", externalCustomerId: null, externalSubscriptionId: null, externalPaymentMethodId: null, externalPriceId: null, plan: null, "active", BillingPaymentKinds.Webhook, amount: null, currency: null, new DateTime(2026, 4, 28), currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null));
        Assert.Throws<ArgumentException>(() =>
            CreatePaymentForUpdate(Guid.Empty));
    }

    [Fact]
    public void BillingPayment_ApplyProviderResult_UpdatesEveryProviderField() {
        BillingPayment payment = CreatePaymentForUpdate();
        var subscriptionId = Guid.NewGuid();
        DateTime periodStart = Now.AddDays(1);
        DateTime periodEnd = Now.AddMonths(1);

        payment.ApplyProviderResult(
            billingSubscriptionId: subscriptionId,
            externalCustomerId: "customer_2",
            externalSubscriptionId: "subscription_2",
            externalPaymentMethodId: "method_2",
            externalPriceId: "price_2",
            plan: "annual",
            status: "paid",
            kind: "provider_result",
            amount: 20m,
            currency: "eur",
            currentPeriodStartUtc: periodStart,
            currentPeriodEndUtc: periodEnd,
            webhookEventId: "event_2",
            providerMetadataJson: "{\"updated\":true}",
            tax: 2m,
            fee: 1m,
            earnings: 17m,
            payoutCurrency: "usd",
            payoutEarnings: 18m,
            occurredAtUtc: Now);

        Assert.Multiple(
            () => Assert.Equal(subscriptionId, payment.BillingSubscriptionId),
            () => Assert.Equal("customer_2", payment.ExternalCustomerId),
            () => Assert.Equal("subscription_2", payment.ExternalSubscriptionId),
            () => Assert.Equal("method_2", payment.ExternalPaymentMethodId),
            () => Assert.Equal("price_2", payment.ExternalPriceId),
            () => Assert.Equal("annual", payment.Plan),
            () => Assert.Equal("paid", payment.Status),
            () => Assert.Equal("provider_result", payment.Kind),
            () => Assert.Equal(20m, payment.Amount),
            () => Assert.Equal("EUR", payment.Currency),
            () => Assert.Equal(2m, payment.Tax),
            () => Assert.Equal(1m, payment.Fee),
            () => Assert.Equal(17m, payment.Earnings),
            () => Assert.Equal("USD", payment.PayoutCurrency),
            () => Assert.Equal(18m, payment.PayoutEarnings),
            () => Assert.Equal(Now, payment.OccurredAtUtc),
            () => Assert.Equal(periodStart, payment.CurrentPeriodStartUtc),
            () => Assert.Equal(periodEnd, payment.CurrentPeriodEndUtc),
            () => Assert.Equal("event_2", payment.WebhookEventId),
            () => Assert.Equal("{\"updated\":true}", payment.ProviderMetadataJson),
            () => Assert.NotNull(payment.ModifiedOnUtc));
    }

    [Fact]
    public void BillingPayment_ApplyProviderResult_WithEmptySubscriptionId_Throws() {
        BillingPayment payment = CreatePaymentForUpdate();

        Assert.Throws<ArgumentException>(() => payment.ApplyProviderResult(
            billingSubscriptionId: Guid.Empty,
            externalCustomerId: null,
            externalSubscriptionId: null,
            externalPaymentMethodId: null,
            externalPriceId: null,
            plan: null,
            status: "paid",
            kind: BillingPaymentKinds.Webhook,
            amount: null,
            currency: null,
            currentPeriodStartUtc: null,
            currentPeriodEndUtc: null,
            webhookEventId: null,
            providerMetadataJson: null));
    }

    private static BillingPayment CreatePaymentForUpdate(Guid? billingSubscriptionId = null) =>
        BillingPayment.Create(
            UserId,
            billingSubscriptionId,
            BillingProviderNames.Stripe,
            "payment_1",
            externalCustomerId: null,
            externalSubscriptionId: null,
            externalPaymentMethodId: null,
            externalPriceId: null,
            plan: null,
            status: "pending",
            kind: BillingPaymentKinds.Webhook,
            amount: null,
            currency: null,
            currentPeriodStartUtc: null,
            currentPeriodEndUtc: null,
            webhookEventId: null,
            providerMetadataJson: null);
}
