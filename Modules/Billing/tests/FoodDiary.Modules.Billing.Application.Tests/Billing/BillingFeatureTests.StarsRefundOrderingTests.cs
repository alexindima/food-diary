using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.CancelSubscription;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.ValueObjects;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    public static TheoryData<string> StarsRefundDeliveryOrders {
        get {
            var orders = new TheoryData<string>();
            foreach (string order in new[] { "ABR", "ARB", "BAR", "BRA", "RAB", "RBA" }) {
                orders.Add(order);
                for (int i = 0; i <= order.Length; i++) {
                    orders.Add(order.Insert(i, "C"));
                }
            }
            return orders;
        }
    }

    [Theory]
    [MemberData(nameof(StarsRefundDeliveryOrders))]
    public async Task Stars_RefundAndRenewalsConvergeAcrossDeliveryOrders(string order) {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        TelegramStarsUpdateModel first = fixture.Payment();
        TelegramStarsUpdateModel renewal = StarsRenewal(fixture, 30, "renewal", 60);
        TelegramStarsUpdateModel refund = fixture.Refund(40, "renewal");
        TelegramStarsUpdateModel latest = StarsRenewal(fixture, 50, "latest", 90);
        bool newerPayment = order.Contains('C', StringComparison.Ordinal);
        foreach (char item in order) {
            TelegramStarsUpdateModel observation = item switch {
                'A' => first,
                'B' => renewal,
                'R' => refund,
                'C' => latest,
                _ => throw new ArgumentOutOfRangeException(nameof(order)),
            };
            ResultAssert.Success(await fixture.SendAsync(observation));
            ResultAssert.Success(await fixture.SendAsync(observation));
            ResultAssert.Success(await fixture.SendAsync(observation with { UpdateId = observation.UpdateId + 1 }));
        }

        BillingPayment credited = Assert.Single(fixture.Payments.Payments, payment => payment.Kind is BillingPaymentKinds.Refund);
        Assert.Multiple(() => {
            Assert.Equal(order.Length + 1, fixture.Payments.Payments.Count);
            Assert.Equal(-500, credited.Amount);
            Assert.Equal(refund.PaymentOccurredAtUtc, credited.OccurredAtUtc);
            Assert.Equal("stars-update:40", credited.WebhookEventId);
            Assert.Equal(fixture.Now.AddDays(30), credited.CurrentPeriodStartUtc);
            Assert.Equal(fixture.Now.AddDays(60), credited.CurrentPeriodEndUtc);
            Assert.Equal("first_charge", fixture.Subscription.ExternalPaymentMethodId);
            Assert.Equal(fixture.Now.AddDays(newerPayment ? 60 : 30), fixture.Subscription.CurrentPeriodStartUtc);
            Assert.Equal(fixture.Now.AddDays(newerPayment ? 90 : 60), fixture.Subscription.CurrentPeriodEndUtc);
            Assert.Equal(newerPayment ? "active" : "refunded", fixture.Subscription.Status);
            Assert.Equal(newerPayment, fixture.Profile.HasPaidPremium);
            Assert.Equal(!newerPayment, TelegramStarsBillingState.IsRefundCancellationPending(fixture.Subscription.ProviderMetadataJson));
        });
        await fixture.Gateway.DidNotReceiveWithAnyArgs().CancelSubscriptionAsync(default!, default);
        await fixture.RecoverAsync();
        ResultAssert.Success(await fixture.SendAsync(refund with { UpdateId = 42 }));
        ResultAssert.Success(await fixture.SendAsync(renewal with { UpdateId = 32 }));
        await fixture.RecoverAsync();

        Assert.Equal(newerPayment ? "active" : "canceled", fixture.Subscription.Status);
        Assert.Equal(!newerPayment, fixture.Subscription.CancelAtPeriodEnd);
        Assert.Equal(newerPayment, fixture.Profile.HasPaidPremium);
        Assert.Null(fixture.Subscription.ProviderMetadataJson);
        if (newerPayment) {
            Assert.Equal(fixture.Now.AddDays(90), fixture.AccessEnd);
            await fixture.Gateway.DidNotReceiveWithAnyArgs().CancelSubscriptionAsync(default!, default);
        } else {
            await fixture.Gateway.Received(1).CancelSubscriptionAsync(
                Arg.Is<BillingCancellationRequestModel>(request => request.ExternalPaymentMethodId == "first_charge" &&
                    request.CurrentPeriodEndUtc == fixture.Now.AddDays(60)), Arg.Any<CancellationToken>());
        }
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Stars_RecoveryWaitsForBothPeriodAndFirstCharge(bool refundForFirstCharge) {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        string charge = refundForFirstCharge ? "first_charge" : "renewal";
        ResultAssert.Success(await fixture.SendAsync(fixture.Refund(40, charge)));
        BillingPayment refund = Assert.Single(fixture.Payments.Payments, payment => payment.Kind is BillingPaymentKinds.Refund);
        Assert.Null(refund.CurrentPeriodEndUtc);
        Assert.Null(fixture.Subscription.ExternalPaymentMethodId);
        Assert.Null(fixture.Subscription.ProviderMetadataJson);
        await fixture.RecoverAsync();
        if (!refundForFirstCharge) {
            ResultAssert.Success(await fixture.SendAsync(StarsRenewal(fixture, 30, charge, 60)));
            Assert.Equal("refunded", fixture.Subscription.Status);
            Assert.Null(fixture.Subscription.ExternalPaymentMethodId);
            Assert.True(TelegramStarsBillingState.IsRefundCancellationPending(fixture.Subscription.ProviderMetadataJson));
            await fixture.RecoverAsync();
        }
        await fixture.Gateway.DidNotReceiveWithAnyArgs().CancelSubscriptionAsync(default!, default);

        ResultAssert.Success(await fixture.SendAsync(fixture.Payment()));
        Assert.False(fixture.Profile.HasPaidPremium);
        Assert.Equal("refunded", fixture.Subscription.Status);
        Assert.Equal(fixture.Now.AddDays(refundForFirstCharge ? 30 : 60), refund.CurrentPeriodEndUtc);
        await fixture.RecoverAsync();
        await fixture.Gateway.Received(1).CancelSubscriptionAsync(
            Arg.Is<BillingCancellationRequestModel>(request => request.ExternalPaymentMethodId == "first_charge"),
            Arg.Any<CancellationToken>());
        Assert.Equal("canceled", fixture.Subscription.Status);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Stars_InFlightRefundCancellationPreservesNewerPeriodAndItsOwnRefund(bool alsoRefundNewPeriod) {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Refund(25, "first_charge")));
        fixture.Gateway.CancelSubscriptionAsync(Arg.Any<BillingCancellationRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(async call => {
                BillingCancellationRequestModel agreement = call.Arg<BillingCancellationRequestModel>();
                ResultAssert.Success(await fixture.SendAsync(StarsRenewal(fixture, 30, "renewal", 60)));
                if (alsoRefundNewPeriod) {
                    ResultAssert.Success(await fixture.SendAsync(fixture.Refund(40, "renewal")));
                }
                return Result.Success(new BillingCancellationSnapshotModel("active", agreement.CurrentPeriodStartUtc,
                    agreement.CurrentPeriodEndUtc, CancelAtPeriodEnd: true, CanceledAtUtc: null,
                    fixture.Now.AddDays(30), fixture.Now.AddSeconds(1)));
            });
        await fixture.RecoverAsync();
        Assert.Equal(alsoRefundNewPeriod ? "refunded" : "active", fixture.Subscription.Status);
        Assert.Equal(!alsoRefundNewPeriod, fixture.Profile.HasPaidPremium);
        Assert.Equal(fixture.Now.AddDays(60), fixture.Subscription.CurrentPeriodEndUtc);
        Assert.Equal(alsoRefundNewPeriod, TelegramStarsBillingState.IsRefundCancellationPending(fixture.Subscription.ProviderMetadataJson));
        await fixture.RecoverAsync();
        Assert.True(fixture.Subscription.CancelAtPeriodEnd);
        Assert.Equal(alsoRefundNewPeriod ? "canceled" : "active", fixture.Subscription.Status);
        await fixture.Gateway.Received(alsoRefundNewPeriod ? 2 : 1)
            .CancelSubscriptionAsync(Arg.Any<BillingCancellationRequestModel>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(40)]
    [InlineData(41)]
    public async Task Stars_DuplicateRefundRepairsAnUnmatchedLegacyPairWithoutChangingFinancialFacts(long replayId) {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment() with {
            PaymentOccurredAtUtc = fixture.Now.AddDays(-35),
            SubscriptionExpirationUtc = fixture.Now.AddDays(-5),
        }));
        ResultAssert.Success(await fixture.SendAsync(fixture.Refund(40, "renewal")));
        BillingPayment refund = Assert.Single(fixture.Payments.Payments, payment => payment.Kind is BillingPaymentKinds.Refund);
        Assert.Null(refund.CurrentPeriodEndUtc);
        await fixture.Payments.AddAsync(BillingPayment.CreateWithFinancials(fixture.Profile.UserId, fixture.Subscription.TypedId,
            BillingProviderNames.TelegramStars, "renewal", fixture.Subscription.ExternalCustomerId, "invoice_owned",
            externalPaymentMethodId: null, fixture.Subscription.ExternalPriceId, "monthly", "active", BillingPaymentKinds.Renewal,
            BillingPaymentFinancials.FromFields(500, "XTR"), fixture.Now.AddDays(-5), fixture.Now.AddDays(25),
            "stars-update:30", providerMetadataJson: null, fixture.Now.AddDays(-5)));

        UseLegacyStarsReceipt(fixture, "stars-update:40", "stars.refund", "renewal");
        ResultAssert.Success(await fixture.SendAsync(fixture.Refund(replayId, "renewal")));

        Assert.Equal("refunded", fixture.Subscription.Status);
        Assert.Equal(fixture.Now.AddDays(25), fixture.Subscription.CurrentPeriodEndUtc);
        Assert.Equal(fixture.Now.AddDays(25), refund.CurrentPeriodEndUtc);
        Assert.Equal(fixture.Now, refund.OccurredAtUtc);
        Assert.Equal("stars-update:40", refund.WebhookEventId);
        Assert.Equal(4, fixture.Payments.Payments.Count);
        Assert.False(fixture.Profile.HasPaidPremium);
        await fixture.RecoverAsync();
        Assert.Equal("canceled", fixture.Subscription.Status);
    }

    private static void UseLegacyStarsReceipt(StarsFixture fixture, string eventId, string kind, string charge) {
        BillingWebhookEvent receipt = Assert.Single(fixture.Events.Events, item => string.Equals(item.EventId, eventId, StringComparison.Ordinal));
        fixture.Events.Events.Remove(receipt);
        fixture.Events.Events.Add(BillingWebhookEvent.CreateProcessed(BillingProviderNames.TelegramStars, eventId, kind, charge,
            fixture.Now, payloadJson: null));
    }

    [Theory]
    [InlineData(20, false)]
    [InlineData(21, true)]
    public async Task Stars_LegacyRenewalCannotAuthorizeCancellationAndFirstPaymentReplayRepairsIt(long replayId, bool manual) {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Refund(40, "renewal")));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment()));
        await fixture.Payments.AddAsync(BillingPayment.CreateWithFinancials(fixture.Profile.UserId, fixture.Subscription.TypedId,
            BillingProviderNames.TelegramStars, "renewal", fixture.Subscription.ExternalCustomerId, "invoice_owned",
            externalPaymentMethodId: null, fixture.Subscription.ExternalPriceId, "monthly", "active", BillingPaymentKinds.Renewal,
            BillingPaymentFinancials.FromFields(500, "XTR"), fixture.Now.AddDays(30), fixture.Now.AddDays(60),
            "stars-update:30", providerMetadataJson: null, fixture.Now.AddDays(30)));
        fixture.Subscription.ApplyProviderSnapshot(BillingProviderNames.TelegramStars, "invoice_owned", "renewal",
            fixture.Subscription.ExternalPriceId, "monthly", "active", fixture.Now, fixture.Now.AddDays(30),
            cancelAtPeriodEnd: false, canceledAtUtc: null, trialStartUtc: null, trialEndUtc: null, "stars-update:20",
            fixture.Now, TelegramStarsBillingState.RefundCancellationPending, webhookOccurredAtUtc: fixture.Now);

        ResultAssert.Failure(await fixture.Sender.Send(new CancelSubscriptionCommand(fixture.Profile.UserId.Value,
            BillingAgreementVersion.FromSubscription(fixture.Subscription)), CancellationToken.None), "Billing.CancellationUnavailable");
        await fixture.RecoverAsync();
        await fixture.Gateway.DidNotReceiveWithAnyArgs().CancelSubscriptionAsync(default!, default);

        TelegramStarsUpdateModel replay = fixture.Payment() with { UpdateId = replayId };
        UseLegacyStarsReceipt(fixture, "stars-update:20", "stars.payment", "first_charge");
        ResultAssert.Success(await fixture.SendAsync(replay));
        Assert.Equal("first_charge", fixture.Subscription.ExternalPaymentMethodId);
        Assert.Equal("refunded", fixture.Subscription.Status);
        Assert.Equal(fixture.Now.AddDays(60), fixture.Subscription.CurrentPeriodEndUtc);
        Assert.False(fixture.Profile.HasPaidPremium);
        Assert.True(TelegramStarsBillingState.IsRefundCancellationPending(fixture.Subscription.ProviderMetadataJson));
        if (manual) {
            ResultAssert.Success(await fixture.Sender.Send(new CancelSubscriptionCommand(fixture.Profile.UserId.Value,
                BillingAgreementVersion.FromSubscription(fixture.Subscription)), CancellationToken.None));
        } else {
            await fixture.RecoverAsync();
        }
        ResultAssert.Success(await fixture.SendAsync(replay));
        ResultAssert.Success(await fixture.SendAsync(fixture.Refund(41, "renewal")));
        await fixture.RecoverAsync();
        Assert.Equal("canceled", fixture.Subscription.Status);
        Assert.Null(fixture.Subscription.ProviderMetadataJson);
        Assert.Equal(4, fixture.Payments.Payments.Count);
        await fixture.Gateway.Received(1).CancelSubscriptionAsync(
            Arg.Is<BillingCancellationRequestModel>(request => request.ExternalPaymentMethodId == "first_charge"), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task Stars_RefundCannotBorrowPeriodFromAnotherInvoice() {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment()));
        await fixture.Payments.AddAsync(fixture.Order("other_invoice"));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment() with {
            UpdateId = 30,
            PaymentChargeId = "foreign",
            InvoicePayload = "other_invoice",
        }));

        ResultAssert.Failure(await fixture.SendAsync(fixture.Refund(40, "foreign")), "Billing.TelegramUpdateQuarantined");
        Assert.True(fixture.Profile.HasPaidPremium);
        Assert.Null(fixture.Subscription.ProviderMetadataJson);
        Assert.DoesNotContain(fixture.Payments.Payments, payment => payment.Kind is BillingPaymentKinds.Refund);
    }

    private static TelegramStarsUpdateModel StarsRenewal(StarsFixture fixture, long id, string charge, int endDay) =>
        fixture.Payment() with {
            UpdateId = id,
            PaymentChargeId = charge,
            IsFirstRecurring = false,
            SubscriptionExpirationUtc = fixture.Now.AddDays(endDay),
        };
}
