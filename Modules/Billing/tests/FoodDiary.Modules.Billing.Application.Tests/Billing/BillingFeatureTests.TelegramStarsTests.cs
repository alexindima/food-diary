using System.Globalization;
using System.Text.Json;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.ProcessTelegramStarsUpdate;
using FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession;
using FoodDiary.Modules.Billing.Application.Commands.CancelSubscription;
using FoodDiary.Modules.Billing.Application.Commands.RecoverStarsRefundCancellation;
using FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhookInbox;
using FoodDiary.Modules.Billing.Contracts.Commands.ProcessBillingWebhookInbox;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Application.Queries.GetBillingOverview;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.ValueObjects;
using FoodDiary.Modules.Users.Contracts.Commands.EnsureUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Commands.RemoveUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Users.Contracts.Queries.CheckUserAccess;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Stars_CheckoutRequiresTelegramLink_AndPersistsQuotedPriceWithoutEmail(bool linked) {
        var userId = UserId.New();
        var profile = new UserBillingProfileModel(userId, Email: null, IsActive: true, IsDeleted: false,
            HasPaidPremium: false, PremiumTrialStartedAtUtc: null, PremiumTrialEndsAtUtc: null, TelegramUserId: linked ? 123 : null);
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<CheckUserAccessQuery>(), Arg.Any<CancellationToken>()).Returns((Error?)null);
        sender.Send(Arg.Any<GetUserBillingProfileQuery>(), Arg.Any<CancellationToken>()).Returns(Result.Success(profile));
        IBillingProviderGateway gateway = Substitute.For<IBillingProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.TelegramStars);
        gateway.CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(new BillingCheckoutSessionModel("stars_invoice", "https://t.me/$owned",
                "123:" + userId.Value.ToString("N", CultureInfo.InvariantCulture), "stars_test_5m_500", "monthly", 500, "XTR", SubscriptionPeriodSeconds: 300)));
        IBillingProviderGatewayAccessor gateways = Substitute.For<IBillingProviderGatewayAccessor>();
        gateways.GetProviderOrDefault(BillingProviderNames.TelegramStars).Returns(gateway);
        var payments = new RecordingBillingPaymentRepository();
        var handler = new CreateCheckoutSessionCommandHandler(sender, new InMemoryBillingSubscriptionRepository(), payments,
            gateways, TimeProvider.System, new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());
        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(userId.Value, "monthly", BillingProviderNames.TelegramStars), CancellationToken.None);
        Assert.Equal(linked, result.IsSuccess);
        if (linked) {
            BillingPayment order = Assert.Single(payments.Payments);
            Assert.Equal(500, order.Amount);
            Assert.Equal("XTR", order.Currency);
            Assert.NotNull(order.ProviderMetadataJson);
            using var metadata = JsonDocument.Parse(order.ProviderMetadataJson);
            Assert.Equal(300, metadata.RootElement.GetProperty("subscriptionPeriodSeconds").GetInt32());
            await gateway.Received(1).CreateCheckoutSessionAsync(Arg.Is<BillingCheckoutSessionRequestModel>(request =>
                request.TelegramUserId == 123 && request.Email == string.Empty), Arg.Any<CancellationToken>());
        } else {
            Assert.Equal("Billing.TelegramNotLinked", result.Error.Code);
            await gateway.DidNotReceive().CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>());
        }
    }

    [Fact]
    public async Task Stars_ConfirmedPaymentGrantsSharedTimedPremiumWithoutEmail_AndDuplicateChargeIsHarmless() {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        Assert.Equal("invoice_owned", fixture.Subscription.ExternalSubscriptionId);
        TelegramStarsUpdateModel paid = fixture.Payment();
        ResultAssert.Success(await fixture.SendAsync(paid));
        ResultAssert.Success(await fixture.SendAsync(paid));
        ResultAssert.Success(await fixture.SendAsync(paid with { UpdateId = 21 }));
        Assert.Multiple(() => {
            Assert.Equal(fixture.Now, fixture.Subscription.CurrentPeriodStartUtc);
            Assert.Equal(fixture.Now.AddDays(30), fixture.Subscription.CurrentPeriodEndUtc);
            Assert.Equal("first_charge", fixture.Subscription.ExternalPaymentMethodId);
            Assert.Equal(2, fixture.Payments.Payments.Count);
            Assert.Equal(500, fixture.Payments.Payments.Last().Amount);
            Assert.Equal("XTR", fixture.Payments.Payments.Last().Currency);
            Assert.True(fixture.Profile.HasPaidPremium);
            Assert.Equal(fixture.Now.AddDays(30), fixture.AccessEnd);
        });
    }

    [Theory]
    [InlineData(300)]
    [InlineData(2592000)]
    public async Task Stars_SavedQuotePeriodDrivesPurchaseRenewalAndRefund(int periodSeconds) {
        var fixture = new StarsFixture(orderMetadata: "{\"subscriptionPeriodSeconds\":" + periodSeconds.ToString(CultureInfo.InvariantCulture) + "}");
        Assert.True(ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout())).CheckoutApproved);
        TelegramStarsUpdateModel paid = fixture.Payment() with { SubscriptionExpirationUtc = fixture.Now.AddSeconds(periodSeconds) };
        ResultAssert.Success(await fixture.SendAsync(paid));
        Assert.Multiple(() => {
            Assert.Equal(TimeSpan.FromSeconds(periodSeconds), fixture.Subscription.CurrentPeriodEndUtc - fixture.Subscription.CurrentPeriodStartUtc);
            Assert.Equal(fixture.Now, fixture.Subscription.CurrentPeriodStartUtc);
            Assert.Equal(fixture.Now.AddSeconds(periodSeconds), fixture.AccessEnd);
            Assert.Equal(fixture.Now, fixture.Payments.Payments.Last().CurrentPeriodStartUtc);
        });
        DateTime renewalStart = fixture.Now.AddSeconds(periodSeconds);
        DateTime renewalEnd = renewalStart.AddSeconds(periodSeconds);
        ResultAssert.Success(await fixture.SendAsync(paid with {
            UpdateId = 40,
            PaymentChargeId = "short_renewal",
            IsFirstRecurring = false,
            SubscriptionExpirationUtc = renewalEnd,
            PaymentOccurredAtUtc = renewalStart,
        }));
        Assert.Multiple(() => {
            Assert.Equal(renewalStart, fixture.Subscription.CurrentPeriodStartUtc);
            Assert.Equal(renewalEnd, fixture.AccessEnd);
        });
        ResultAssert.Success(await fixture.SendAsync(fixture.Refund(50, "short_renewal")));
        Assert.Multiple(() => {
            Assert.Equal(renewalStart, fixture.Payments.Payments.Last().CurrentPeriodStartUtc);
            Assert.Equal(renewalEnd, fixture.Payments.Payments.Last().CurrentPeriodEndUtc);
            Assert.False(fixture.Profile.HasPaidPremium);
        });
    }

    [Theory]
    [InlineData("{\"subscriptionPeriodSeconds\":0}")]
    [InlineData("{\"subscriptionPeriodSeconds\":60}")]
    [InlineData("{\"subscriptionPeriodSeconds\":\"300\"}")]
    [InlineData("{}")]
    [InlineData("null")]
    [InlineData("[]")]
    public async Task Stars_InvalidSavedPeriodCannotApproveCheckoutOrGrantPremium(string metadata) {
        var fixture = new StarsFixture(orderMetadata: metadata);
        Assert.False(ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout())).CheckoutApproved);
        ResultAssert.Failure(await fixture.SendAsync(fixture.Payment()));
        Assert.False(fixture.Profile.HasPaidPremium);
        Assert.Single(fixture.Payments.Payments);
    }

    [Theory]
    [InlineData(124, "XTR", 500)]
    [InlineData(123, "USD", 500)]
    [InlineData(123, "XTR", 499)]
    public async Task Stars_PreCheckoutRejectsWrongOwnerCurrencyOrAmount(long actor, string currency, int amount) {
        var fixture = new StarsFixture();
        Result<TelegramStarsUpdateResultModel> result = await fixture.SendAsync(fixture.PreCheckout() with {
            TelegramUserId = actor,
            Currency = currency,
            TotalAmount = amount,
        });
        ResultAssert.Success(result);
        Assert.Multiple(() => {
            Assert.False(result.Value.CheckoutApproved);
            Assert.Null(fixture.Subscription.ExternalSubscriptionId);
            Assert.False(fixture.Profile.HasPaidPremium);
        });
    }

    [Fact]
    public async Task Stars_StaleInvoiceOrUnlinkedAccountCannotBeApproved() {
        var fixture = new StarsFixture(stale: true);
        Assert.False((await fixture.SendAsync(fixture.PreCheckout())).Value.CheckoutApproved);
        fixture = new StarsFixture();
        fixture.Profile = fixture.Profile with { TelegramUserId = null };
        Assert.False((await fixture.SendAsync(fixture.PreCheckout())).Value.CheckoutApproved);
    }

    [Fact]
    public async Task Stars_SecondInvoiceCannotPassWhileOneInvoiceIsReserved() {
        var fixture = new StarsFixture();
        Assert.True((await fixture.SendAsync(fixture.PreCheckout())).Value.CheckoutApproved);
        Assert.True((await fixture.SendAsync(fixture.PreCheckout())).Value.CheckoutApproved);
        Assert.False((await fixture.SendAsync(fixture.PreCheckout() with { UpdateId = 11 })).Value.CheckoutApproved);
        await fixture.Payments.AddAsync(fixture.Order("invoice_other"));
        Assert.False((await fixture.SendAsync(fixture.PreCheckout() with { UpdateId = 11, InvoicePayload = "invoice_other" })).Value.CheckoutApproved);
    }

    [Fact]
    public async Task Stars_RenewalUsesProviderPeriod_OlderPaymentAndStateCannotShrinkIt() {
        var fixture = new StarsFixture();
        await fixture.SendAsync(fixture.PreCheckout());
        await fixture.SendAsync(fixture.Payment());
        await fixture.SendAsync(fixture.State(30, "canceled"));
        await fixture.SendAsync(fixture.Payment() with {
            UpdateId = 40,
            PaymentChargeId = "renewal_charge",
            IsFirstRecurring = false,
            SubscriptionExpirationUtc = fixture.Now.AddDays(60),
        });
        await fixture.SendAsync(fixture.Payment() with { UpdateId = 41, PaymentChargeId = "delayed_charge" });
        await fixture.SendAsync(fixture.State(29, "active"));
        Assert.Multiple(() => {
            Assert.Equal(fixture.Now.AddDays(60), fixture.Subscription.CurrentPeriodEndUtc);
            Assert.Equal(fixture.Now.AddDays(30), fixture.Subscription.CurrentPeriodStartUtc);
            Assert.True(fixture.Subscription.CancelAtPeriodEnd);
            Assert.Equal("first_charge", fixture.Subscription.ExternalPaymentMethodId);
            Assert.Equal(fixture.Now.AddDays(60), fixture.AccessEnd);
        });
    }

    [Fact]
    public async Task Stars_RefundOfOldPeriodPreservesRenewal_RefundOfCurrentPaymentRevokesAccess() {
        var fixture = new StarsFixture();
        await fixture.SendAsync(fixture.PreCheckout());
        await fixture.SendAsync(fixture.Payment());
        await fixture.SendAsync(fixture.Payment() with {
            UpdateId = 30,
            PaymentChargeId = "renewal_charge",
            IsFirstRecurring = false,
            SubscriptionExpirationUtc = fixture.Now.AddDays(60),
        });
        await fixture.SendAsync(fixture.Refund(40, "first_charge"));
        Assert.True(fixture.Profile.HasPaidPremium);
        Assert.Equal(fixture.Now.AddDays(60), fixture.Subscription.CurrentPeriodEndUtc);
        await fixture.SendAsync(fixture.Refund(50, "renewal_charge"));
        Assert.False(fixture.Profile.HasPaidPremium);
        Assert.Equal("refunded", fixture.Subscription.Status);
        Assert.Equal(1, (await fixture.RecoverAsync()).Processed);
        Assert.Equal("canceled", fixture.Subscription.Status);
        Assert.Equal(-500, fixture.Payments.Payments.Last().Amount);
    }

    [Fact]
    public async Task Stars_RefundBeforePaymentPreventsDelayedChargeFromRestoringAccess() {
        var fixture = new StarsFixture();
        await fixture.SendAsync(fixture.PreCheckout());
        await fixture.SendAsync(fixture.Refund(30, "first_charge"));
        await fixture.SendAsync(fixture.Payment());
        Assert.False(fixture.Profile.HasPaidPremium);
    }

    [Fact]
    public async Task Stars_RefundRetriesProviderCancellationAfterCommittedRevocation() {
        var fixture = new StarsFixture(cancellationFailures: 1);
        await fixture.SendAsync(fixture.PreCheckout());
        string charge = new('x', 255);
        await fixture.SendAsync(fixture.Payment() with { PaymentChargeId = charge });
        TelegramStarsUpdateModel refund = fixture.Refund(30, charge);
        ResultAssert.Success(await fixture.SendAsync(refund));
        await fixture.Gateway.DidNotReceiveWithAnyArgs().CancelSubscriptionAsync(default!, default);
        Assert.False(fixture.Profile.HasPaidPremium);
        Assert.Equal(1, (await fixture.RecoverAsync()).Failed);
        Assert.Equal("refunded", fixture.Subscription.Status);
        ResultAssert.Success(await fixture.SendAsync(refund));
        Assert.Equal("refunded", fixture.Subscription.Status);
        Assert.Equal(1, (await fixture.RecoverAsync()).Processed);
        Assert.Equal("canceled", fixture.Subscription.Status);
        Assert.Null(fixture.Subscription.ProviderMetadataJson);
        Assert.Equal(3, fixture.Payments.Payments.Count);
        Assert.True(fixture.Payments.Payments.Last().ExternalPaymentId.Length <= 255);
    }

    [Fact]
    public async Task Stars_RefundCancellationContinuesForInactiveDeletedAccount() {
        var fixture = new StarsFixture();
        await fixture.SendAsync(fixture.PreCheckout());
        await fixture.SendAsync(fixture.Payment());
        fixture.Profile = fixture.Profile with { IsActive = false, IsDeleted = true };
        ResultAssert.Success(await fixture.SendAsync(fixture.Refund(30, "first_charge")));
        Assert.False(fixture.Profile.HasPaidPremium);
        Assert.Equal(1, (await fixture.RecoverAsync()).Processed);
        Assert.Equal("canceled", fixture.Subscription.Status);
        Assert.Null(fixture.Subscription.ProviderMetadataJson);
    }

    [Fact]
    public async Task Stars_LatePaymentAfterProviderSwitchOnlyRecordsHistory() {
        var fixture = new StarsFixture();
        await fixture.SendAsync(fixture.PreCheckout());
        fixture.Subscription.UpdateCheckoutContext(BillingProviderNames.Paddle, "ctm_new", "pri_new", "monthly");
        await fixture.SendAsync(fixture.Payment());
        Assert.Equal(BillingProviderNames.Paddle, fixture.Subscription.Provider);
        Assert.False(fixture.Profile.HasPaidPremium);
        Assert.Equal(2, fixture.Payments.Payments.Count);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Stars_PaymentWhileDeleted_IsRecoveredOnActivationAndStillRevocable(bool renewal) {
        var fixture = new StarsFixture();
        await fixture.SendAsync(fixture.PreCheckout());
        if (renewal) {
            await fixture.SendAsync(fixture.Payment());
        }
        fixture.Profile = fixture.Profile with { IsActive = false, IsDeleted = true };
        TelegramStarsUpdateModel payment = renewal
            ? fixture.Payment() with {
                UpdateId = 40,
                PaymentChargeId = "renewal_charge",
                IsFirstRecurring = false,
                SubscriptionExpirationUtc = fixture.Now.AddDays(60),
            }
            : fixture.Payment();
        Assert.True((await fixture.SendAsync(payment)).IsSuccess);
        Assert.False(fixture.Profile.HasPaidPremium);
        Assert.False(fixture.Subscription.PremiumRoleManagedByBilling);

        IBillingTransactionLock transactionLock = Substitute.For<IBillingTransactionLock>();
        var activation = new BillingSubscriptionActivation(transactionLock, fixture.Subscriptions, new FixedDateTimeProvider(fixture.Now));
        UserSubscriptionAccess? decision = await activation.ReconcileAsync(
            fixture.Profile.UserId, hasPremiumRole: false, fixture.AccessEnd, CancellationToken.None);
        Assert.Equal(new UserSubscriptionAccess(Granted: true, payment.SubscriptionExpirationUtc), decision);
        Assert.True(fixture.Subscription.PremiumRoleManagedByBilling);
        await transactionLock.Received(1).AcquireAsync($"billing-user:{fixture.Profile.UserId.Value:N}", CancellationToken.None);

        fixture.Profile = fixture.Profile with { IsActive = true, IsDeleted = false, HasPaidPremium = true };
        Assert.True((await fixture.SendAsync(payment)).IsSuccess);
        Assert.True(fixture.Profile.HasPaidPremium);
        Assert.True((await fixture.SendAsync(fixture.Refund(50, payment.PaymentChargeId!))).IsSuccess);
        Assert.False(fixture.Profile.HasPaidPremium);
        Assert.False(fixture.Subscription.PremiumRoleManagedByBilling);
    }

    [Theory]
    [InlineData("active", 0, true, false, false)]
    [InlineData("refunded", 7, true, false, false)]
    [InlineData("active", 7, false, true, null)]
    [InlineData("refunded", 7, false, true, null)]
    [InlineData("active", 7, false, false, true)]
    public async Task Stars_ActivationUsesCurrentAccessPolicyAndRespectsIndependentGrants(
        string status, int days, bool managed, bool hasPremium, bool? expected) {
        var fixture = new StarsFixture();
        DateTime end = fixture.Now.AddDays(days);
        fixture.Subscription.ApplyProviderSnapshot(BillingProviderNames.TelegramStars, "invoice_owned", "charge", "price", "monthly",
            status, end.AddDays(-30), end, cancelAtPeriodEnd: true, canceledAtUtc: null, trialStartUtc: null, trialEndUtc: null, "event", fixture.Now);
        fixture.Subscription.MarkPremiumRoleManagedByBilling(managed, fixture.Now);
        var activation = new BillingSubscriptionActivation(Substitute.For<IBillingTransactionLock>(), fixture.Subscriptions,
            new FixedDateTimeProvider(fixture.Now));

        UserSubscriptionAccess? decision = await activation.ReconcileAsync(
            fixture.Profile.UserId, hasPremium, accessEndsAtUtc: null, CancellationToken.None);

        Assert.Equal(expected, decision?.Granted);
        Assert.Equal(expected ?? managed, fixture.Subscription.PremiumRoleManagedByBilling);
        Assert.Equal(expected == true ? end : null, decision?.EndsAtUtc);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StarsFixture {
        public DateTime Now { get; }
        public DateTime? AccessEnd { get; private set; }
        public UserBillingProfileModel Profile { get; set; }
        public BillingSubscription Subscription { get; }
        public RecordingBillingPaymentRepository Payments { get; } = new();
        public ISender Sender { get; } = Substitute.For<ISender>();
        public IBillingProviderGateway Gateway { get; } = Substitute.For<IBillingProviderGateway>();
        public InMemoryBillingSubscriptionRepository Subscriptions { get; }
        public RecordingBillingWebhookEventRepository Events { get; }
        private readonly ProcessTelegramStarsUpdateCommandHandler _handler;
        private readonly string? _orderMetadata;

        public StarsFixture(bool stale = false, int cancellationFailures = 0,
            RecordingBillingWebhookEventRepository? events = null, string? orderMetadata = null) {
            _orderMetadata = orderMetadata;
            Now = DateTime.UtcNow.AddMinutes(stale ? 16 : 0);
            var clock = new FixedDateTimeProvider(Now);
            Profile = new UserBillingProfileModel(UserId.New(), Email: null, IsActive: true, IsDeleted: false,
                HasPaidPremium: false, PremiumTrialStartedAtUtc: null, PremiumTrialEndsAtUtc: null, TelegramUserId: 123);
            Subscription = BillingSubscription.CreatePending(Profile.UserId, BillingProviderNames.TelegramStars, CustomerId, "stars_30d_500", "monthly");
            var subscriptions = new InMemoryBillingSubscriptionRepository(Subscription);
            Subscriptions = subscriptions;
            Events = events ?? new RecordingBillingWebhookEventRepository();
            Payments.Payments.Add(Order("invoice_owned"));
            ISender sender = Sender;
            sender.Send(Arg.Any<GetUserBillingProfileIncludingDeletedQuery>(), Arg.Any<CancellationToken>()).Returns(_ => Profile);
            sender.Send(Arg.Any<GetUserBillingProfileQuery>(), Arg.Any<CancellationToken>()).Returns(_ =>
                Profile.IsActive && !Profile.IsDeleted ? Result.Success(Profile) : Result.Failure<UserBillingProfileModel>(new Error("User.Inactive", "Account is inactive.")));
            sender.Send(Arg.Any<CheckUserAccessQuery>(), Arg.Any<CancellationToken>()).Returns(_ =>
                Profile.IsActive && !Profile.IsDeleted ? null : new Error("User.Inactive", "Account is inactive."));
            sender.Send(Arg.Any<EnsureUserPremiumRoleCommand>(), Arg.Any<CancellationToken>()).Returns(call => {
                AccessEnd = call.Arg<EnsureUserPremiumRoleCommand>().AccessEndsAtUtc;
                Profile = Profile with { HasPaidPremium = true };
                return Unit.Value;
            });
            sender.Send(Arg.Any<RemoveUserPremiumRoleCommand>(), Arg.Any<CancellationToken>()).Returns(_ => {
                Profile = Profile with { HasPaidPremium = false };
                return Unit.Value;
            });
            IBillingPublicConfigProvider config = Substitute.For<IBillingPublicConfigProvider>();
            config.GetPublicConfig().Returns(new BillingPublicConfigModel(BillingProviderNames.Paddle, PaddleClientToken: null,
                [BillingProviderNames.Paddle, BillingProviderNames.TelegramStars], TelegramStarsPrice: 500));
            var access = new BillingAccessService(sender, subscriptions, clock);
            var recorder = new BillingCancellationRecorder(Substitute.For<IBillingCancellationRepository>(), clock);
            IBillingProviderGateway gateway = Gateway;
            gateway.CancelSubscriptionAsync(Arg.Any<BillingCancellationRequestModel>(), Arg.Any<CancellationToken>()).Returns(call => {
                if (cancellationFailures-- > 0) {
                    return Result.Failure<BillingCancellationSnapshotModel>(BillingErrors.ProviderOperationFailed(BillingProviderNames.TelegramStars, "Temporary provider failure"));
                }
                BillingCancellationRequestModel request = call.Arg<BillingCancellationRequestModel>();
                DateTime end = request.CurrentPeriodEndUtc ?? Now;
                return Result.Success(new BillingCancellationSnapshotModel("active", request.CurrentPeriodStartUtc, end,
                    CancelAtPeriodEnd: true, CanceledAtUtc: null, end, Now));
            });
            IBillingProviderGatewayAccessor gateways = Substitute.For<IBillingProviderGatewayAccessor>();
            gateways.GetProviderOrDefault(BillingProviderNames.TelegramStars).Returns(gateway);
            var cancel = new CancelSubscriptionCommandHandler(sender, subscriptions, Payments, gateways, new NoopBillingCheckoutLock(),
                new NoOpBillingTransactionRunner(), recorder, access, clock);
            sender.Send(Arg.Any<CancelSubscriptionCommand>(), Arg.Any<CancellationToken>())
                .Returns(call => cancel.Handle(call.Arg<CancelSubscriptionCommand>(), call.Arg<CancellationToken>()));
            var recovery = new RecoverStarsRefundCancellationCommandHandler(subscriptions, Payments, gateways, new NoopBillingCheckoutLock(),
                new NoOpBillingTransactionRunner(), access, recorder, clock);
            sender.Send(Arg.Any<RecoverStarsRefundCancellationCommand>(), Arg.Any<CancellationToken>())
                .Returns(call => recovery.Handle(call.Arg<RecoverStarsRefundCancellationCommand>(), call.Arg<CancellationToken>()));
            GetBillingOverviewQueryHandler overview = CreateBillingOverviewHandler(sender, subscriptions, config, clock);
            sender.Send(Arg.Any<GetBillingOverviewQuery>(), Arg.Any<CancellationToken>())
                .Returns(call => overview.Handle(call.Arg<GetBillingOverviewQuery>(), call.Arg<CancellationToken>()));
            _handler = new ProcessTelegramStarsUpdateCommandHandler(Payments, subscriptions, Events,
                new NoOpBillingTransactionRunner(), sender, access, config, recorder, clock);
        }

        public BillingPayment Order(string payload) => BillingPayment.CreateWithFinancials(Profile.UserId, Subscription.TypedId,
            BillingProviderNames.TelegramStars, payload, CustomerId, externalSubscriptionId: null, externalPaymentMethodId: null,
            "stars_30d_500", "monthly", BillingSubscription.PendingCheckoutStatus, BillingPaymentKinds.Checkout,
            BillingPaymentFinancials.FromFields(500, "XTR"), currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            webhookEventId: null, providerMetadataJson: _orderMetadata);

        private string CustomerId => "123:" + Profile.UserId.Value.ToString("N", CultureInfo.InvariantCulture);

        public TelegramStarsUpdateModel PreCheckout() => new(10, 123, "pre_checkout", "invoice_owned", "XTR", 500);
        public TelegramStarsUpdateModel Payment() => new(20, 123, "payment", "invoice_owned", "XTR", 500, "first_charge",
            Now.AddDays(30), Now, IsRecurring: true, IsFirstRecurring: true);
        public TelegramStarsUpdateModel Refund(long id, string charge) => new(id, 123, "refund", "invoice_owned", "XTR", 500,
            charge, PaymentOccurredAtUtc: Now);
        public TelegramStarsUpdateModel State(long id, string state) => new(id, 123, "subscription", "invoice_owned", SubscriptionState: state);
        public Task<Result<TelegramStarsUpdateResultModel>> SendAsync(TelegramStarsUpdateModel update) =>
            _handler.Handle(new ProcessTelegramStarsUpdateCommand(update), CancellationToken.None);

        public Task<BillingWebhookInboxRunResult> RecoverAsync() {
            IStarsRefundRecoveryReadRepository refunds = Substitute.For<IStarsRefundRecoveryReadRepository>();
            refunds.GetPendingStarsRefundsAsync(Arg.Any<string>(), 3, Arg.Any<CancellationToken>())
                .Returns(Task.FromResult<IReadOnlyList<UserId>>([Profile.UserId]));
            return new ProcessBillingWebhookInboxCommandHandler(Events, Sender, refunds)
                .Handle(new ProcessBillingWebhookInboxCommand(100), CancellationToken.None);
        }
    }
}
