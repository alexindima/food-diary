using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Results;
using System.Text.Json;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.CancelSubscription;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Domain.Entities;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Theory]
    [InlineData(31)]
    [InlineData(45)]
    public async Task Stars_RenewalCannotReorderAutoRenewalState(long renewalId) {
        const string metadata = """{"subscriptionPeriodSeconds":2592000,"invoiceUrl":"https://t.me/$original","extra":{"v":1}}""";
        var fixture = new StarsFixture(orderMetadata: metadata);
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment()));
        ResultAssert.Success(await fixture.SendAsync(fixture.State(40, "canceled")));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment() with {
            UpdateId = renewalId,
            PaymentChargeId = "renewal",
            IsFirstRecurring = false,
            SubscriptionExpirationUtc = fixture.Now.AddDays(60),
        }));
        ResultAssert.Success(await fixture.SendAsync(fixture.State(39, "active")));
        BillingPayment invoice = Assert.Single(fixture.Payments.Payments, payment => payment.Kind is BillingPaymentKinds.Checkout);
        using var updated = JsonDocument.Parse(invoice.ProviderMetadataJson!);
        Assert.Multiple(() => {
            Assert.True(fixture.Subscription.CancelAtPeriodEnd);
            Assert.Equal(fixture.Now.AddDays(60), fixture.Subscription.CurrentPeriodEndUtc);
            Assert.Equal("https://t.me/$original", updated.RootElement.GetProperty("invoiceUrl").GetString());
            Assert.Equal(1, updated.RootElement.GetProperty("extra").GetProperty("v").GetInt32());
        });

        ResultAssert.Success(await fixture.SendAsync(fixture.State(41, "active")));
        Assert.False(fixture.Subscription.CancelAtPeriodEnd);
    }

    [Theory]
    [InlineData(7, true)]
    [InlineData(8, false)]
    public async Task Stars_StateSequenceCanRestartOnlyAfterWeekOfInactivity(int elapsedDays, bool canceled) {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment()));
        ResultAssert.Success(await fixture.SendAsync(fixture.State(40, "canceled")));
        BillingPayment invoice = Assert.Single(fixture.Payments.Payments, payment => payment.Kind is BillingPaymentKinds.Checkout);
        DateTime observed = fixture.Now.AddDays(-elapsedDays);
        invoice.UpdateStarsInvoiceMetadata(JsonSerializer.Serialize(new {
            subscriptionPeriodSeconds = 2592000,
            subscriptionState = new { UpdateId = 40, ObservedAtUtc = observed },
        }), observed);

        ResultAssert.Success(await fixture.SendAsync(fixture.State(5, "active")));

        Assert.Equal(canceled, fixture.Subscription.CancelAtPeriodEnd);
    }

    [Theory]
    [InlineData(20)]
    [InlineData(35)]
    public async Task Stars_DuplicateInitialPaymentRepairsMissingAgreementOnlyFromTheOriginalTransaction(long duplicateId) {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment() with {
            UpdateId = 30,
            PaymentChargeId = "renewal",
            IsFirstRecurring = false,
            SubscriptionExpirationUtc = fixture.Now.AddDays(60),
        }));
        BillingSubscription subscription = fixture.Subscription;
        subscription.ApplyProviderSnapshot(BillingProviderNames.TelegramStars, "invoice_owned", externalPaymentMethodId: null,
            subscription.ExternalPriceId, "monthly", "active", fixture.Now.AddDays(30), fixture.Now.AddDays(60),
            cancelAtPeriodEnd: false, canceledAtUtc: null, trialStartUtc: null, trialEndUtc: null,
            "stars-update:30", fixture.Now, webhookOccurredAtUtc: fixture.Now);

        ResultAssert.Failure(await fixture.SendAsync(fixture.Payment() with { UpdateId = 30, PaymentChargeId = "renewal" }),
            "Billing.WebhookValidationFailed");
        Assert.Null(subscription.ExternalPaymentMethodId);
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment() with { UpdateId = duplicateId }));

        Assert.Multiple(() => {
            Assert.Equal("first_charge", subscription.ExternalPaymentMethodId);
            Assert.Equal(fixture.Now.AddDays(60), subscription.CurrentPeriodEndUtc);
            Assert.Equal("stars-update:30", subscription.LastWebhookEventId);
            Assert.Single(fixture.Payments.Payments, payment => payment.Kind is BillingPaymentKinds.Transaction);
        });
    }

    [Fact]
    public async Task Stars_ProviderConfirmsCancellationWhileRenewalArrives_PreservesLatestPaidPeriod() {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment()));
        fixture.Gateway.CancelSubscriptionAsync(Arg.Any<BillingCancellationRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(async call => {
                BillingCancellationRequestModel before = call.Arg<BillingCancellationRequestModel>();
                ResultAssert.Success(await fixture.SendAsync(fixture.Payment() with {
                    UpdateId = 30,
                    PaymentChargeId = "renewal",
                    IsFirstRecurring = false,
                    SubscriptionExpirationUtc = fixture.Now.AddDays(60),
                }));
                return Result.Success(new BillingCancellationSnapshotModel("active", before.CurrentPeriodStartUtc,
                    before.CurrentPeriodEndUtc, CancelAtPeriodEnd: true, CanceledAtUtc: null,
                    fixture.Now.AddDays(30), fixture.Now.AddSeconds(1)));
            });

        ResultAssert.Success(await fixture.Sender.Send(new CancelSubscriptionCommand(
            fixture.Profile.UserId.Value, BillingAgreementVersion.FromSubscription(fixture.Subscription)), CancellationToken.None));

        Assert.Multiple(() => {
            Assert.True(fixture.Subscription.CancelAtPeriodEnd);
            Assert.Equal(fixture.Now.AddDays(60), fixture.Subscription.CurrentPeriodEndUtc);
            Assert.Equal(fixture.Now.AddDays(30), fixture.Subscription.CurrentPeriodStartUtc);
            Assert.Equal(fixture.Now.AddDays(60), fixture.AccessEnd);
        });
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Stars_FirstChargeRemainsCancelableInEitherDeliveryOrder(bool renewalFirst) {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        TelegramStarsUpdateModel initial = fixture.Payment();
        TelegramStarsUpdateModel renewal = initial with {
            UpdateId = 30,
            IsFirstRecurring = false,
            PaymentChargeId = "renewal",
            SubscriptionExpirationUtc = fixture.Now.AddDays(60),
        };
        ResultAssert.Success(await fixture.SendAsync(renewalFirst ? renewal : initial));
        await fixture.Payments.AddAsync(fixture.Order("other_invoice"));
        ResultAssert.Success(await fixture.SendAsync(initial with {
            UpdateId = 21,
            InvoicePayload = "other_invoice",
            PaymentChargeId = "foreign",
        }));
        ResultAssert.Success(await fixture.SendAsync(renewalFirst ? initial : renewal));
        ResultAssert.Success(await fixture.SendAsync(initial));
        ResultAssert.Success(await fixture.SendAsync(renewal));
        ResultAssert.Success(await fixture.SendAsync(initial with { UpdateId = 22, PaymentChargeId = "different" }));

        ResultAssert.Success(await fixture.Sender.Send(new CancelSubscriptionCommand(
            fixture.Profile.UserId.Value, BillingAgreementVersion.FromSubscription(fixture.Subscription)), CancellationToken.None));

        await fixture.Gateway.Received(1).CancelSubscriptionAsync(
            Arg.Is<BillingCancellationRequestModel>(request => request.ExternalPaymentMethodId == "first_charge" &&
                request.ExternalSubscriptionId == "invoice_owned"), Arg.Any<CancellationToken>());
        Assert.Multiple(() => {
            Assert.True(fixture.Subscription.CancelAtPeriodEnd);
            Assert.Equal(fixture.Now.AddDays(60), fixture.Subscription.CurrentPeriodEndUtc);
            Assert.Equal(fixture.Now.AddDays(30), fixture.Subscription.CurrentPeriodStartUtc);
            Assert.Single(fixture.Payments.Payments, payment => payment.ExternalPaymentId is "first_charge");
        });
    }
}
