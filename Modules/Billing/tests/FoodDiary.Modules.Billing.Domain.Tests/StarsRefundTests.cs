using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Domain.Tests;

public sealed class StarsRefundTests {
    [Fact]
    public void CompleteStarsRefundPeriod_RequiresSameChargeAndInvoiceAndFillsPeriodOnlyOnce() {
        var user = UserId.New();
        var subscription = new BillingSubscriptionId(Guid.NewGuid());
        DateTime paid = DateTime.UnixEpoch.AddDays(100);
        DateTime returned = paid.AddDays(2);
        BillingPayment Charge(string charge, string invoice) =>
            BillingPayment.CreateWithFinancials(user, subscription, BillingProviderNames.TelegramStars, charge,
                "payer", invoice, externalPaymentMethodId: null, "price", "monthly", "active", BillingPaymentKinds.Renewal,
                BillingPaymentFinancials.FromFields(500, "XTR"), paid, paid.AddDays(30), "payment",
                providerMetadataJson: null, paid);
        var refund = BillingPayment.CreateWithFinancials(user, subscription, BillingProviderNames.TelegramStars,
            BillingPayment.StarsRefundId("charge"), "payer", "invoice", externalPaymentMethodId: null, "price", "monthly",
            "refunded", BillingPaymentKinds.Refund, BillingPaymentFinancials.FromFields(-500, "XTR"),
            currentPeriodStartUtc: null, currentPeriodEndUtc: null, "refund", providerMetadataJson: null, returned);
        BillingPayment original = Charge("charge", "invoice");

        Assert.Throws<InvalidOperationException>(() => refund.CompleteStarsRefundPeriod(Charge("other", "invoice"), returned));
        Assert.Throws<InvalidOperationException>(() => refund.CompleteStarsRefundPeriod(Charge("charge", "other"), returned));
        Assert.Throws<ArgumentOutOfRangeException>(() => refund.CompleteStarsRefundPeriod(original, DateTime.MinValue));
        Assert.Null(refund.CurrentPeriodStartUtc);
        Assert.Null(refund.CurrentPeriodEndUtc);
        refund.CompleteStarsRefundPeriod(original, returned.AddDays(1));
        Assert.Throws<InvalidOperationException>(() => refund.CompleteStarsRefundPeriod(original, returned.AddDays(2)));
        Assert.Equal(paid, refund.CurrentPeriodStartUtc);
        Assert.Equal(paid.AddDays(30), refund.CurrentPeriodEndUtc);
        Assert.Equal(returned, refund.OccurredAtUtc);
        Assert.Equal("refund", refund.WebhookEventId);
        Assert.Equal(-500, refund.Amount);
    }
}
