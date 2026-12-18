using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Queries.CheckUserAccess;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FluentValidation.TestHelper;
using System.Security.Cryptography;
using System.Text;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task CreateCheckoutSession_WithoutVerifiedEmail_DoesNotCallProvider(bool telegramOnly) {
        User user = telegramOnly ? User.CreateTelegram(123456, "inaccessible") : User.Create("unverified@example.com", "hash");
        var gateway = new FakeBillingProviderGateway(BillingProviderNames.Paddle);
        var subscriptions = new InMemoryBillingSubscriptionRepository();
        var payments = new RecordingBillingPaymentRepository();
        var handler = new CreateCheckoutSessionCommandHandler(
            new FakeUserRepository(user),
            subscriptions,
            payments,
            new FakeBillingProviderGatewayAccessor(gateway),
            new FixedDateTimeProvider(Now),
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(user.Id.Value, "monthly", BillingProviderNames.Paddle),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("User.EmailRequired", result.Error.Code);
        Assert.Null(gateway.LastCheckoutRequest);
        Assert.Empty(subscriptions.Subscriptions);
        Assert.Empty(payments.Payments);
    }

    [Fact]
    public async Task CreateCheckoutSessionValidator_WithPaddedPlanAndProvider_ReturnsSuccess() {
        TestValidationResult<CreateCheckoutSessionCommand> result = await new CreateCheckoutSessionCommandValidator().TestValidateAsync(
            new CreateCheckoutSessionCommand(Guid.NewGuid(), " Monthly ", $" {BillingProviderNames.YooKassa} "));

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task CreateCheckoutSessionValidator_WithBlankProvider_ReturnsSuccess() {
        TestValidationResult<CreateCheckoutSessionCommand> result = await new CreateCheckoutSessionCommandValidator().TestValidateAsync(
            new CreateCheckoutSessionCommand(Guid.NewGuid(), "monthly", " "));

        result.ShouldNotHaveAnyValidationErrors();
    }

    [Fact]
    public async Task CreateCheckoutSession_WithRequestedProvider_CreatesPendingSubscriptionAndCheckoutPayment() {
        var user = User.Create("buyer@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var yooKassaGateway = new FakeBillingProviderGateway(
            BillingProviderNames.YooKassa,
            checkoutSession: new BillingCheckoutSessionModel(
                "pay_123",
                "https://checkout.example/pay_123",
                "customer_123",
                "price_monthly",
                "monthly"));
        var accessor = new FakeBillingProviderGatewayAccessor(
            activeProvider: new FakeBillingProviderGateway(BillingProviderNames.Paddle),
            yooKassaGateway);
        var handler = new CreateCheckoutSessionCommandHandler(
            userRepository,
            subscriptionRepository,
            paymentRepository,
            accessor,
            new FixedDateTimeProvider(Now),
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(
                user.Id.Value,
                " Monthly ",
                $" {BillingProviderNames.YooKassa} ",
                "checkout-request-id"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("https://checkout.example/pay_123", result.Value.Url);
        BillingSubscription subscription = Assert.Single(subscriptionRepository.Subscriptions);
        Assert.Equal(BillingProviderNames.YooKassa, subscription.Provider);
        Assert.Equal("customer_123", subscription.ExternalCustomerId);
        Assert.Equal(BillingSubscription.PendingCheckoutStatus, subscription.Status);
        Assert.Equal("checkout-request-id", yooKassaGateway.LastCheckoutRequest?.IdempotencyKey);

        BillingPayment payment = Assert.Single(paymentRepository.Payments);
        Assert.Equal(BillingPaymentKinds.Checkout, payment.Kind);
        Assert.Equal("pay_123", payment.ExternalPaymentId);
        Assert.Equal(subscription.Id, payment.BillingSubscriptionId);
    }

    [Fact]
    public async Task CreateCheckoutSession_WithExistingInactiveSubscription_UpdatesCheckoutContext() {
        var user = User.Create("existing-checkout@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.Paddle,
            "customer_old",
            "sub_old",
            "pm_old",
            "canceled",
            Now.AddMonths(-2),
            Now.AddMonths(-1),
            "evt_canceled",
            Now.AddMonths(-1));
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(subscription);
        var paymentRepository = new RecordingBillingPaymentRepository();
        var gateway = new FakeBillingProviderGateway(
            BillingProviderNames.Paddle,
            checkoutSession: new BillingCheckoutSessionModel(
                "session_new",
                "https://checkout.example/session_new",
                "customer_new",
                "price_yearly",
                "yearly"));
        var handler = new CreateCheckoutSessionCommandHandler(
            new FakeUserRepository(user),
            subscriptionRepository,
            paymentRepository,
            new FakeBillingProviderGatewayAccessor(gateway),
            new FixedDateTimeProvider(Now),
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(user.Id.Value, " Yearly ", Provider: null),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(1, subscriptionRepository.UpdateCount);
        Assert.Equal("customer_new", subscription.ExternalCustomerId);
        Assert.Equal("price_yearly", subscription.ExternalPriceId);
        Assert.Equal("yearly", subscription.Plan);
        byte[] expectedKeyHash = SHA256.HashData(Encoding.UTF8.GetBytes($"{user.Id.Value:N}:yearly"));
        Assert.Equal(
            $"checkout-{Convert.ToHexString(expectedKeyHash).ToLowerInvariant()}",
            gateway.LastCheckoutRequest?.IdempotencyKey);
        BillingPayment payment = Assert.Single(paymentRepository.Payments);
        Assert.Equal(subscription.Id, payment.BillingSubscriptionId);
        Assert.Equal("session_new", payment.ExternalPaymentId);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("00000000-0000-0000-0000-000000000000")]
    public async Task CreateCheckoutSession_WithInvalidUserId_ReturnsInvalidToken(string? userIdValue) {
        var handler = new CreateCheckoutSessionCommandHandler(
            new FakeUserRepository(),
            new InMemoryBillingSubscriptionRepository(),
            new RecordingBillingPaymentRepository(),
            new FakeBillingProviderGatewayAccessor(new FakeBillingProviderGateway(BillingProviderNames.Paddle)),
            new FixedDateTimeProvider(Now),
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());
        Guid? userId = userIdValue is null ? null : Guid.Parse(userIdValue);

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(userId, "monthly", BillingProviderNames.Paddle),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task CreateCheckoutSession_WhenUserIsMissing_ReturnsInvalidToken() {
        var handler = new CreateCheckoutSessionCommandHandler(
            new FakeUserRepository(),
            new InMemoryBillingSubscriptionRepository(),
            new RecordingBillingPaymentRepository(),
            new FakeBillingProviderGatewayAccessor(new FakeBillingProviderGateway(BillingProviderNames.Paddle)),
            new FixedDateTimeProvider(Now),
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(Guid.NewGuid(), "monthly", BillingProviderNames.Paddle),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task CreateCheckoutSession_WhenUserLoadFailsAfterAccessCheck_ReturnsFailure() {
        var userId = UserId.New();
        ISender userContextService = Substitute.For<ISender>();
        userContextService.Send(new CheckUserAccessQuery(UserId: userId), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<Error?>(null));
        userContextService.Send(new GetUserBillingProfileQuery(UserId: userId), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<UserBillingProfileModel>(AuthenticationErrors.InvalidToken)));
        var handler = new CreateCheckoutSessionCommandHandler(
            userContextService,
            new InMemoryBillingSubscriptionRepository(),
            new RecordingBillingPaymentRepository(),
            new FakeBillingProviderGatewayAccessor(new FakeBillingProviderGateway(BillingProviderNames.Paddle)),
            new FixedDateTimeProvider(Now),
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(userId.Value, "monthly", BillingProviderNames.Paddle),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Theory]
    [InlineData("active")]
    [InlineData("trialing")]
    [InlineData("past_due")]
    public async Task CreateCheckoutSession_WithActivePaidSubscription_ReturnsAlreadyActive(string status) {
        var user = User.Create($"{status}@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.Paddle,
            $"customer_{status}",
            $"sub_{status}",
            $"pm_{status}",
            status,
            Now.AddDays(-1),
            Now.AddDays(1),
            $"evt_{status}",
            Now);
        var paymentRepository = new RecordingBillingPaymentRepository();
        var handler = new CreateCheckoutSessionCommandHandler(
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(subscription),
            paymentRepository,
            new FakeBillingProviderGatewayAccessor(new FakeBillingProviderGateway(BillingProviderNames.Paddle)),
            new FixedDateTimeProvider(Now),
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(user.Id.Value, "monthly", BillingProviderNames.Paddle),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.SubscriptionAlreadyActive", result.Error.Code);
        Assert.Empty(paymentRepository.Payments);
    }

    [Fact]
    public async Task CreateCheckoutSession_WhenProviderIsMissing_ReturnsProviderNotConfigured() {
        var user = User.Create("missing-provider@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        var handler = new CreateCheckoutSessionCommandHandler(
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(),
            new RecordingBillingPaymentRepository(),
            new FakeBillingProviderGatewayAccessor(new FakeBillingProviderGateway(BillingProviderNames.Paddle)),
            new FixedDateTimeProvider(Now),
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(user.Id.Value, "monthly", "missing"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.ProviderNotConfigured", result.Error.Code);
    }

    [Fact]
    public async Task CreateCheckoutSession_WhenProviderFails_ReturnsProviderError() {
        var user = User.Create("checkout-failure@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        var paymentRepository = new RecordingBillingPaymentRepository();
        var handler = new CreateCheckoutSessionCommandHandler(
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(),
            paymentRepository,
            new FakeBillingProviderGatewayAccessor(
                new FakeBillingProviderGateway(
                    BillingProviderNames.Paddle,
                    checkoutError: BillingErrors.ProviderOperationFailed(BillingProviderNames.Paddle, "declined"))),
            new FixedDateTimeProvider(Now),
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(user.Id.Value, "monthly", BillingProviderNames.Paddle),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.ProviderOperationFailed", result.Error.Code);
        Assert.Empty(paymentRepository.Payments);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CreateCheckoutSession_WhenPendingCheckoutIsRecent_ReturnsCheckoutAlreadyInProgress(bool hasModifiedTimestamp) {
        var user = User.Create("pending-checkout@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        var subscription = BillingSubscription.CreatePending(
            user.Id,
            BillingProviderNames.Paddle,
            "customer_pending",
            "price_monthly",
            "monthly");
        if (hasModifiedTimestamp) {
            subscription.UpdateCheckoutContext(
                BillingProviderNames.Paddle,
                "customer_pending_updated",
                "price_monthly",
                "monthly");
        }
        var handler = new CreateCheckoutSessionCommandHandler(
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(subscription),
            new RecordingBillingPaymentRepository(),
            new FakeBillingProviderGatewayAccessor(new FakeBillingProviderGateway(BillingProviderNames.Paddle)),
            TimeProvider.System,
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(user.Id.Value, "monthly", BillingProviderNames.Paddle),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.CheckoutAlreadyInProgress", result.Error.Code);
    }

    [Fact]
    public async Task CreateCheckoutSession_SavesUnderWebhookUserLock() {
        var user = User.Create("checkout-uow@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        var transactionRunner = new NoOpBillingTransactionRunner();
        var gateway = new FakeBillingProviderGateway(
            BillingProviderNames.Paddle,
            checkoutSession: new BillingCheckoutSessionModel(
                "session_uow",
                "https://checkout.example/session_uow",
                "customer_uow",
                "price_monthly",
                "monthly"));
        var handler = new CreateCheckoutSessionCommandHandler(
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(),
            new RecordingBillingPaymentRepository(),
            new FakeBillingProviderGatewayAccessor(gateway),
            new FixedDateTimeProvider(Now),
            new NoopBillingCheckoutLock(),
            transactionRunner,
            new RecordingBillingWebhookEventRepository());

        Result<BillingCheckoutSessionModel> result = await handler.Handle(
            new CreateCheckoutSessionCommand(user.Id.Value, "monthly", BillingProviderNames.Paddle),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal($"billing-user:{user.Id.Value:N}", transactionRunner.LastSerializationKey);
    }

}
