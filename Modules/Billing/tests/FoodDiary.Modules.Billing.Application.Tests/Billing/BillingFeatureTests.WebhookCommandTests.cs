using FoodDiary.Mediator;
using Microsoft.Extensions.DependencyInjection;
using FoodDiary.Modules.Billing.Application.Commands.ProcessQueuedBillingWebhook;
using FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhookInbox;
using FoodDiary.Modules.Billing.Contracts.Commands.ProcessBillingWebhookInbox;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using System.Text.Json;
using FluentValidation.TestHelper;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Theory]
    [InlineData("", true)]
    [InlineData("customer_saved", true)]
    [InlineData("customer_other", false)]
    public async Task PaddleAdjustment_UsesTheSavedPaymentOwnerWithoutRequiringCustomerMetadata(string customer, bool accepted) {
        var owner = User.Create("saved-payment@example.com", "hash");
        var other = User.Create("payment-metadata@example.com", "hash");
        var payments = new RecordingBillingPaymentRepository();
        payments.Payments.Add(BillingPayment.Create(owner.Id, billingSubscriptionId: null, BillingProviderNames.Paddle, "txn_saved",
            "customer_saved", "subscription_saved", externalPaymentMethodId: null, "price_monthly", "monthly", "active",
            BillingPaymentKinds.Checkout, 7.99m, "USD", Now, Now.AddMonths(1), webhookEventId: null, providerMetadataJson: null));
        var resolver = new BillingWebhookContextResolver(new InMemoryBillingSubscriptionRepository(),
            new FakeUserRepository(owner, other), payments);
        BillingWebhookEventModel message = CreateWebhookPaymentEvent(other, "evt_adjustment", "") with {
            ExternalCustomerId = customer,
            ExternalSubscriptionId = null,
            ExternalPaymentId = "adj_new",
            RelatedTransactionId = "txn_saved",
            UpdatesSubscription = false,
            FinancialAction = "refund",
        };

        Result<BillingWebhookProcessingContext?> result = await resolver.ResolveAsync(BillingProviderNames.Paddle,
            message, new RecordingBillingWebhookEventRepository(), CancellationToken.None);

        Assert.Equal(accepted, result.IsSuccess);
        if (accepted) {
            Assert.Equal(owner.Id, Assert.IsType<BillingWebhookProcessingContext>(result.Value).User.UserId);
        }
    }

    [Fact]
    public async Task PaddleWebhook_UnknownCustomerCannotSelectAnAccountThroughMetadata() {
        var user = User.Create("unbound-paddle@example.com", "hash");
        var subscriptions = new InMemoryBillingSubscriptionRepository();
        var resolver = new BillingWebhookContextResolver(subscriptions, new FakeUserRepository(user));
        BillingWebhookEventModel message = CreateWebhookPaymentEvent(user, "evt_unbound", "sub_unbound");

        Result<BillingWebhookProcessingContext?> result = await resolver.ResolveAsync(
            BillingProviderNames.Paddle, message, new RecordingBillingWebhookEventRepository(), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Empty(subscriptions.Subscriptions);
    }

    [Fact]
    public async Task PaddleWebhook_SavedCustomerBindingTakesPrecedenceOverMetadata() {
        var owner = User.Create("bound-paddle@example.com", "hash");
        var other = User.Create("metadata-paddle@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(owner, BillingProviderNames.Paddle,
            "customer_bound", "subscription_bound", "pm_bound", "active", Now, Now.AddMonths(1), "evt_previous", Now);
        var resolver = new BillingWebhookContextResolver(new InMemoryBillingSubscriptionRepository(subscription),
            new FakeUserRepository(owner, other));
        BillingWebhookEventModel message = CreateWebhookPaymentEvent(other, "evt_bound", "subscription_new") with {
            ExternalCustomerId = "customer_bound",
            OccurredAtUtc = Now.AddMinutes(1),
        };

        Result<BillingWebhookProcessingContext?> result = await resolver.ResolveAsync(
            BillingProviderNames.Paddle, message, new RecordingBillingWebhookEventRepository(), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(owner.Id, Assert.IsType<BillingWebhookProcessingContext>(result.Value).User.UserId);
    }

    [Fact]
    public async Task ProcessBillingWebhookValidator_RejectsOversizedProvider() {
        var command = new ProcessBillingWebhookCommand(
            new string('p', BillingInputLimits.MaximumProviderLength + 1),
            "{}",
            string.Empty);

        TestValidationResult<ProcessBillingWebhookCommand> result =
            await new ProcessBillingWebhookCommandValidator().TestValidateAsync(command);

        result.ShouldHaveValidationErrorFor(value => value.Provider);
    }

    [Fact]
    public async Task ProcessQueuedBillingWebhook_WhenEventIsMissingOrProcessed_ReturnsSuccess() {
        var repository = new RecordingBillingWebhookEventRepository();
        var processedEvent = BillingWebhookEvent.CreateProcessed(
            BillingProviderNames.Paddle,
            "evt_processed_inbox",
            "transaction.completed",
            externalObjectId: null,
            Now,
            payloadJson: null);
        await repository.AddAsync(processedEvent);
        ProcessQueuedBillingWebhookCommandHandler service = CreateInboxHandler(
            repository,
            new NoOpBillingTransactionRunner(),
            processor: null!,
            new FixedDateTimeProvider(Now));

        Result missing = await service.Handle(new ProcessQueuedBillingWebhookCommand(Guid.NewGuid()), CancellationToken.None);
        Result processed = await service.Handle(new ProcessQueuedBillingWebhookCommand(processedEvent.Id), CancellationToken.None);

        ResultAssert.Success(missing);
        ResultAssert.Success(processed);
    }

    [Fact]
    public async Task ProcessQueuedBillingWebhook_WhenStoredEventIsEmpty_ReturnsValidationFailure() {
        var repository = new RecordingBillingWebhookEventRepository();
        var inboxEvent = BillingWebhookEvent.CreateReceived(
            BillingProviderNames.Paddle,
            "evt_empty_inbox",
            "transaction.completed",
            externalObjectId: null,
            Now,
            "{}",
            "null");
        await repository.AddAsync(inboxEvent);
        ProcessQueuedBillingWebhookCommandHandler service = CreateInboxHandler(
            repository,
            new NoOpBillingTransactionRunner(),
            processor: null!,
            new FixedDateTimeProvider(Now));

        Result result = await service.Handle(new ProcessQueuedBillingWebhookCommand(inboxEvent.Id), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal(BillingWebhookEvent.FailedStatus, inboxEvent.Status);
    }

    [Fact]
    public async Task ProcessBillingWebhookInbox_CountsProcessedAndFailedEvents() {
        var user = User.Create("inbox-batch@example.com", "hash");
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(
            CreateSubscriptionSnapshot(user, BillingProviderNames.Paddle, "customer_existing_webhook_payment",
                "sub_batch_valid", "pm_existing_webhook_payment", "active", Now, Now.AddMonths(1), "evt_checkout", Now.AddMinutes(-1)));
        var paymentRepository = new RecordingBillingPaymentRepository();
        var repository = new RecordingBillingWebhookEventRepository();
        BillingWebhookEventModel validModel = CreateWebhookPaymentEvent(user, "evt_batch_valid", "sub_batch_valid");
        var validEvent = BillingWebhookEvent.CreateReceived(
            BillingProviderNames.Paddle,
            validModel.EventId,
            validModel.EventType,
            validModel.ExternalSubscriptionId,
            Now,
            "{}",
            JsonSerializer.Serialize(validModel));
        var invalidEvent = BillingWebhookEvent.CreateReceived(
            BillingProviderNames.Paddle,
            "evt_batch_invalid",
            "transaction.completed",
            externalObjectId: null,
            Now,
            "{}",
            "null");
        await repository.AddAsync(validEvent);
        await repository.AddAsync(invalidEvent);
        var dateTimeProvider = new FixedDateTimeProvider(Now);
        var processor = new BillingWebhookEventProcessor(
            repository,
            new NoOpBillingTransactionRunner(),
            new BillingWebhookContextResolver(subscriptionRepository, userRepository, paymentRepository),
            new BillingWebhookSubscriptionWriter(subscriptionRepository, dateTimeProvider),
            new BillingWebhookPaymentRecorder(paymentRepository),
            new BillingWebhookPremiumRoleSyncer(
                new BillingAccessService(userRepository, subscriptionRepository, dateTimeProvider),
                new NoOpMarketingConversionRecorder()),
            dateTimeProvider, new BillingCancellationRecorder(
            Substitute.For<IBillingCancellationRepository>(), TimeProvider.System));
        ProcessQueuedBillingWebhookCommandHandler service = CreateInboxHandler(
            repository,
            new NoOpBillingTransactionRunner(),
            processor,
            dateTimeProvider);

        await using ServiceProvider provider = new ServiceCollection().AddFoodDiaryMediator(_ => { })
            .AddSingleton<IRequestHandler<ProcessQueuedBillingWebhookCommand, Result>>(service).BuildServiceProvider();
        var batch = new ProcessBillingWebhookInboxCommandHandler(repository, provider.GetRequiredService<ISender>(),
            Substitute.For<IStarsRefundRecoveryReadRepository>());
        BillingWebhookInboxRunResult result = await batch.Handle(new ProcessBillingWebhookInboxCommand(10), CancellationToken.None);

        Assert.Equal(new BillingWebhookInboxRunResult(Processed: 1, Failed: 1), result);
    }
    [Fact]
    public async Task ProcessBillingWebhook_WhenQueueOnly_PersistsReceivedEventWithoutBusinessEffects() {
        var user = User.Create("queued-webhook@example.com", "hash");
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        BillingWebhookEventModel webhookModel = CreateWebhookPaymentEvent(user, "evt_queued", "sub_queued");
        var gateway = new FakeBillingProviderGateway(BillingProviderNames.Paddle, webhookEvent: webhookModel);
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            gateway,
            userRepository,
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(
                BillingProviderNames.Paddle,
                "{\"event_id\":\"evt_queued\"}",
                "signature",
                QueueOnly: true),
            CancellationToken.None);

        ResultAssert.Success(result);
        BillingWebhookEvent storedEvent = Assert.Single(webhookEventRepository.Events);
        Assert.Multiple(
            () => Assert.Equal(BillingWebhookEvent.ReceivedStatus, storedEvent.Status),
            () => Assert.Null(storedEvent.ProcessedAtUtc),
            () => Assert.NotNull(storedEvent.ParsedEventJson),
            () => Assert.Empty(subscriptionRepository.Subscriptions),
            () => Assert.Empty(paymentRepository.Payments));
    }

    [Fact]
    public async Task ProcessQueuedBillingWebhook_AppliesEffectsAndMarksInboxEventProcessed() {
        var user = User.Create("queued-processor@example.com", "hash");
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        BillingWebhookEventModel webhookModel = CreateWebhookPaymentEvent(user, "evt_queued_process", "sub_queued_process");
        var inboxEvent = BillingWebhookEvent.CreateReceived(
            BillingProviderNames.YooKassa,
            webhookModel.EventId,
            webhookModel.EventType,
            webhookModel.ExternalSubscriptionId,
            Now,
            "{}",
            JsonSerializer.Serialize(webhookModel));
        await webhookEventRepository.AddAsync(inboxEvent);

        var dateTimeProvider = new FixedDateTimeProvider(Now);
        var billingAccessService = new BillingAccessService(userRepository, subscriptionRepository, dateTimeProvider);
        var processor = new BillingWebhookEventProcessor(
            webhookEventRepository,
            new NoOpBillingTransactionRunner(),
            new BillingWebhookContextResolver(subscriptionRepository, userRepository, paymentRepository),
            new BillingWebhookSubscriptionWriter(subscriptionRepository, dateTimeProvider),
            new BillingWebhookPaymentRecorder(paymentRepository),
            new BillingWebhookPremiumRoleSyncer(
                billingAccessService,
                new NoOpMarketingConversionRecorder()),
            dateTimeProvider, new BillingCancellationRecorder(
            Substitute.For<IBillingCancellationRepository>(), TimeProvider.System));
        ProcessQueuedBillingWebhookCommandHandler handler = CreateInboxHandler(
            webhookEventRepository,
            new NoOpBillingTransactionRunner(),
            processor,
            dateTimeProvider);

        Result result = await handler.Handle(
            new ProcessQueuedBillingWebhookCommand(inboxEvent.Id),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(BillingWebhookEvent.ProcessedStatus, inboxEvent.Status),
            () => Assert.Equal(Now, inboxEvent.ProcessedAtUtc),
            () => Assert.Single(subscriptionRepository.Subscriptions),
            () => Assert.Single(paymentRepository.Payments));
    }

    [Fact]
    public async Task ProcessQueuedBillingWebhook_WhenConcurrentPaymentAlreadyExists_PersistsInboxCompletion() {
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        BillingWebhookEventModel webhookModel = new(
            "evt_queued_duplicate_payment",
            "payment.succeeded",
            "customer_queued_duplicate_payment",
            ExternalSubscriptionId: null,
            ExternalPaymentMethodId: null,
            ExternalPriceId: null,
            Plan: null,
            Status: "active",
            CurrentPeriodStartUtc: null,
            CurrentPeriodEndUtc: null,
            CancelAtPeriodEnd: false,
            CanceledAtUtc: null,
            TrialStartUtc: null,
            TrialEndUtc: null,
            Amount: 7.99m,
            Currency: "USD",
            ProviderMetadataJson: null,
            UserId: null,
            ExternalPaymentId: "pay_queued_duplicate_payment",
            UpdatesSubscription: false);
        var inboxEvent = BillingWebhookEvent.CreateReceived(
            BillingProviderNames.Paddle,
            webhookModel.EventId,
            webhookModel.EventType,
            webhookModel.ExternalPaymentId,
            Now,
            "{}",
            JsonSerializer.Serialize(webhookModel));
        await webhookEventRepository.AddAsync(inboxEvent);
        var transactionRunner = new DuplicatePaymentBillingTransactionRunner();
        var processor = new BillingWebhookEventProcessor(
            webhookEventRepository,
            transactionRunner,
            billingWebhookContextResolver: new BillingWebhookContextResolver(new InMemoryBillingSubscriptionRepository(), new FakeUserRepository()),
            billingWebhookSubscriptionWriter: null!,
            billingWebhookPaymentRecorder: null!,
            billingWebhookPremiumRoleSyncer: null!,
            new FixedDateTimeProvider(Now), new BillingCancellationRecorder(
            Substitute.For<IBillingCancellationRepository>(), TimeProvider.System));

        Result result = await processor.ProcessAsync(
            BillingProviderNames.Paddle,
            "{}",
            webhookModel,
            inboxEvent,
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(BillingWebhookEvent.ProcessedStatus, inboxEvent.Status),
            () => Assert.Equal(Now, inboxEvent.ProcessedAtUtc),
            () => Assert.Equal(1, transactionRunner.CompletionTransactionCount));
    }

    [Fact]
    public async Task ProcessQueuedBillingWebhook_WhenStoredEventIsInvalid_SchedulesRetry() {
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        var inboxEvent = BillingWebhookEvent.CreateReceived(
            BillingProviderNames.Paddle,
            "evt_invalid_queued",
            "transaction.completed",
            "txn_invalid_queued",
            Now,
            "{}",
            "{}");
        typeof(BillingWebhookEvent)
            .GetProperty(nameof(BillingWebhookEvent.ParsedEventJson))!
            .SetValue(inboxEvent, "{invalid-json");
        await webhookEventRepository.AddAsync(inboxEvent);
        var dateTimeProvider = new FixedDateTimeProvider(Now);
        var userRepository = new FakeUserRepository();
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var processor = new BillingWebhookEventProcessor(
            webhookEventRepository,
            new NoOpBillingTransactionRunner(),
            new BillingWebhookContextResolver(subscriptionRepository, userRepository, paymentRepository),
            new BillingWebhookSubscriptionWriter(subscriptionRepository, dateTimeProvider),
            new BillingWebhookPaymentRecorder(paymentRepository),
            new BillingWebhookPremiumRoleSyncer(
                new BillingAccessService(userRepository, subscriptionRepository, dateTimeProvider),
                new NoOpMarketingConversionRecorder()),
            dateTimeProvider, new BillingCancellationRecorder(
            Substitute.For<IBillingCancellationRepository>(), TimeProvider.System));
        ProcessQueuedBillingWebhookCommandHandler handler = CreateInboxHandler(
            webhookEventRepository,
            new NoOpBillingTransactionRunner(),
            processor,
            dateTimeProvider);

        Result result = await handler.Handle(
            new ProcessQueuedBillingWebhookCommand(inboxEvent.Id),
            CancellationToken.None);

        Assert.Multiple(
            () => Assert.True(result.IsFailure),
            () => Assert.Equal(BillingWebhookEvent.FailedStatus, inboxEvent.Status),
            () => Assert.Equal(1, inboxEvent.AttemptCount),
            () => Assert.Equal(Now.AddMinutes(1), inboxEvent.NextAttemptAtUtc),
            () => Assert.False(string.IsNullOrWhiteSpace(inboxEvent.ErrorMessage)));
    }

    [Fact]
    public async Task ProcessBillingWebhook_ForPaddleSubscriptionQuantityAboveOne_FailsClosed() {
        var user = User.Create("paddle-quantity@example.com", "hash");
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        var gateway = new FakeBillingProviderGateway(
            BillingProviderNames.Paddle,
            webhookEvent: new BillingWebhookEventModel(
                "evt_quantity_5",
                "subscription.created",
                "customer_quantity",
                "sub_quantity",
                ExternalPaymentMethodId: null,
                "price_monthly",
                "monthly",
                "active",
                Now,
                Now.AddMonths(1),
                CancelAtPeriodEnd: false,
                CanceledAtUtc: null,
                TrialStartUtc: null,
                TrialEndUtc: null,
                Amount: null,
                Currency: null,
                ProviderMetadataJson: null,
                user.Id.Value,
                OccurredAtUtc: Now,
                Quantity: 5));
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            gateway,
            userRepository,
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.Paddle, "{}", "signature"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("quantity", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        Assert.Empty(subscriptionRepository.Subscriptions);
        Assert.Empty(webhookEventRepository.Events);
    }

    [Fact]
    public async Task ProcessBillingWebhook_ForNewEvent_StoresSubscriptionPaymentWebhookAndAddsPremiumRole() {
        var user = User.Create("premium@example.com", "hash");
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        const string providerMetadataJson = "{\"payment_id\":\"pay_456\"}";
        var webhookModel = new BillingWebhookEventModel(
            "evt_1",
            "payment.succeeded",
            "customer_456",
            "pay_456",
            "pm_456",
            "price_monthly",
            "monthly",
            "active",
            Now,
            Now.AddMonths(1),
            CancelAtPeriodEnd: false,
            CanceledAtUtc: null,
            TrialStartUtc: null,
            TrialEndUtc: null,
            7.99m,
            "USD",
            providerMetadataJson,
            user.Id.Value);
        var gateway = new FakeBillingProviderGateway(BillingProviderNames.YooKassa, webhookEvent: webhookModel);
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            gateway,
            userRepository,
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{\"event\":\"payment.succeeded\"}", string.Empty),
            CancellationToken.None);

        ResultAssert.Success(result);
        BillingSubscription subscription = Assert.Single(subscriptionRepository.Subscriptions);
        Assert.Equal("active", subscription.Status);
        Assert.Equal("pay_456", subscription.ExternalSubscriptionId);
        Assert.Equal("pm_456", subscription.ExternalPaymentMethodId);
        Assert.Equal(providerMetadataJson, subscription.ProviderMetadataJson);

        BillingPayment payment = Assert.Single(paymentRepository.Payments);
        Assert.Equal(BillingPaymentKinds.Webhook, payment.Kind);
        Assert.Equal("pay_456", payment.ExternalPaymentId);
        Assert.Equal(7.99m, payment.Amount);
        Assert.Equal("USD", payment.Currency);
        Assert.Equal("evt_1", payment.WebhookEventId);

        BillingWebhookEvent webhookEvent = Assert.Single(webhookEventRepository.Events);
        Assert.Equal("evt_1", webhookEvent.EventId);
        Assert.Equal("processed", webhookEvent.Status);
        Assert.True(user.HasRole(RoleNames.Premium));
        Assert.Equal(1, userRepository.RoleMembershipWriteCount);
        Assert.Equal(0, userRepository.UpdateCount);
    }

    [Fact]
    public async Task ProcessBillingWebhook_ForDuplicateEvent_ReturnsSuccessWithoutMutation() {
        var user = User.Create("premium@example.com", "hash");
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        webhookEventRepository.ProcessedEventIds.Add("evt_duplicate");
        var gateway = new FakeBillingProviderGateway(
            BillingProviderNames.YooKassa,
            webhookEvent: new BillingWebhookEventModel(
                "evt_duplicate",
                "payment.succeeded",
                "customer_456",
                "pay_456",
                "pm_456",
                "price_monthly",
                "monthly",
                "active",
                Now,
                Now.AddMonths(1),
                CancelAtPeriodEnd: false,
                CanceledAtUtc: null,
                TrialStartUtc: null,
                TrialEndUtc: null,
                7.99m,
                "USD",
                ProviderMetadataJson: null,
                user.Id.Value));
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            gateway,
            userRepository,
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(subscriptionRepository.Subscriptions);
        Assert.Empty(paymentRepository.Payments);
        Assert.Empty(webhookEventRepository.Events);
        Assert.Equal(0, userRepository.UpdateCount);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenProviderIsUnknown_ReturnsInvalidProvider() {
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(BillingProviderNames.Paddle),
            new FakeUserRepository(),
            new InMemoryBillingSubscriptionRepository(),
            new RecordingBillingPaymentRepository(),
            new RecordingBillingWebhookEventRepository());

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand("unknown", "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.InvalidProvider", result.Error.Code);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenProviderRejectsWebhook_ReturnsProviderError() {
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(
                BillingProviderNames.YooKassa,
                webhookError: BillingErrors.WebhookValidationFailed("bad signature")),
            new FakeUserRepository(),
            new InMemoryBillingSubscriptionRepository(),
            new RecordingBillingPaymentRepository(),
            new RecordingBillingWebhookEventRepository());

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", "bad"),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenProviderIgnoresWebhook_ReturnsSuccessWithoutMutation() {
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(BillingProviderNames.YooKassa),
            new FakeUserRepository(),
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(subscriptionRepository.Subscriptions);
        Assert.Empty(paymentRepository.Payments);
        Assert.Empty(webhookEventRepository.Events);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenSubscriptionAlreadyHandledEvent_RecordsMissingPaymentWithoutChangingSubscription() {
        var user = User.Create("subscription-duplicate-event@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.YooKassa,
            "customer_duplicate_subscription",
            "pay_duplicate_subscription",
            "pm_duplicate_subscription",
            "active",
            Now.AddMonths(-1),
            Now.AddMonths(1),
            "evt_duplicate_subscription",
            Now.AddMonths(-1));
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(subscription);
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(
                BillingProviderNames.YooKassa,
                webhookEvent: new BillingWebhookEventModel(
                    "evt_duplicate_subscription",
                    "payment.succeeded",
                    "customer_duplicate_subscription",
                    "pay_duplicate_subscription",
                    "pm_duplicate_subscription",
                    "price_monthly",
                    "monthly",
                    "active",
                    Now,
                    Now.AddMonths(1),
                    CancelAtPeriodEnd: false,
                    CanceledAtUtc: null,
                    TrialStartUtc: null,
                    TrialEndUtc: null,
                    7.99m,
                    "USD",
                    ProviderMetadataJson: null,
                    user.Id.Value)),
            new FakeUserRepository(user),
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("pay_duplicate_subscription", Assert.Single(paymentRepository.Payments).ExternalPaymentId);
        Assert.Equal(BillingWebhookEvent.ProcessedStatus, Assert.Single(webhookEventRepository.Events).Status);
        Assert.Equal(0, subscriptionRepository.UpdateCount);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenEventIsOlderThanAppliedSnapshot_IgnoresStaleEvent() {
        var user = User.Create("stale-webhook@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.YooKassa,
            "customer_stale",
            "subscription_stale",
            "pm_stale",
            "active",
            Now,
            Now.AddMonths(1),
            "evt_newer",
            Now);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(subscription);
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        var staleEvent = new BillingWebhookEventModel(
            "evt_older",
            "subscription.canceled",
            "customer_stale",
            "subscription_stale",
            "pm_stale",
            "price_monthly",
            "monthly",
            "canceled",
            Now.AddMonths(-1),
            Now,
            CancelAtPeriodEnd: false,
            CanceledAtUtc: Now.AddDays(-1),
            TrialStartUtc: null,
            TrialEndUtc: null,
            Amount: null,
            Currency: null,
            ProviderMetadataJson: null,
            user.Id.Value,
            OccurredAtUtc: Now.AddMinutes(-1));
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(BillingProviderNames.YooKassa, webhookEvent: staleEvent),
            new FakeUserRepository(user),
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("active", subscription.Status);
        Assert.Equal(0, subscriptionRepository.UpdateCount);
        Assert.Empty(paymentRepository.Payments);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ProcessBillingWebhook_WhenOrderingIsMissingOrEqualAndSnapshotIsNotAuthoritative_IgnoresEvent(
        bool useEqualTimestamp) {
        var user = User.Create("ambiguous-webhook@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.Paddle,
            "customer_ambiguous",
            "subscription_ambiguous",
            "pm_ambiguous",
            "active",
            Now,
            Now.AddMonths(1),
            "evt_applied",
            Now);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(subscription);
        BillingWebhookEventModel ambiguousEvent = CreateWebhookPaymentEvent(user, "evt_ambiguous", "subscription_ambiguous") with {
            ExternalCustomerId = "customer_ambiguous",
            Status = "canceled",
            OccurredAtUtc = useEqualTimestamp ? Now : null,
            IsAuthoritativeSnapshot = false,
        };
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(BillingProviderNames.Paddle, webhookEvent: ambiguousEvent),
            new FakeUserRepository(user),
            subscriptionRepository,
            new RecordingBillingPaymentRepository(),
            new RecordingBillingWebhookEventRepository());

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.Paddle, "{}", "signature"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("active", subscription.Status);
        Assert.Equal(0, subscriptionRepository.UpdateCount);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenEqualTimestampSnapshotIsAuthoritative_AppliesCurrentProviderState() {
        var user = User.Create("authoritative-webhook@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.Stripe,
            "customer_authoritative",
            "subscription_authoritative",
            "pm_authoritative",
            "active",
            Now,
            Now.AddMonths(1),
            "evt_applied",
            Now);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(subscription);
        BillingWebhookEventModel authoritativeEvent = CreateWebhookPaymentEvent(
            user,
            "evt_authoritative",
            "subscription_authoritative") with {
            ExternalCustomerId = "customer_authoritative",
            Status = "canceled",
            OccurredAtUtc = Now,
            IsAuthoritativeSnapshot = true,
        };
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(BillingProviderNames.Stripe, webhookEvent: authoritativeEvent),
            new FakeUserRepository(user),
            subscriptionRepository,
            new RecordingBillingPaymentRepository(),
            new RecordingBillingWebhookEventRepository());

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.Stripe, "{}", "signature"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("canceled", subscription.Status);
        Assert.Equal(1, subscriptionRepository.UpdateCount);
    }

    [Fact]
    public async Task BillingWebhookEventProcessor_SerializesByUserAndResolvesFreshStateInsideTransaction() {
        var user = User.Create("serialized-webhook@example.com", "hash");
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        var transactionRunner = new NoOpBillingTransactionRunner();
        var dateTimeProvider = new FixedDateTimeProvider(Now);
        var processor = new BillingWebhookEventProcessor(
            webhookEventRepository,
            transactionRunner,
            new BillingWebhookContextResolver(subscriptionRepository, userRepository, paymentRepository),
            new BillingWebhookSubscriptionWriter(subscriptionRepository, dateTimeProvider),
            new BillingWebhookPaymentRecorder(paymentRepository),
            new BillingWebhookPremiumRoleSyncer(
                new BillingAccessService(userRepository, subscriptionRepository, dateTimeProvider),
                new NoOpMarketingConversionRecorder()),
            dateTimeProvider, new BillingCancellationRecorder(
            Substitute.For<IBillingCancellationRepository>(), TimeProvider.System));
        BillingWebhookEventModel webhookEvent = CreateWebhookPaymentEvent(user, "evt_serialized", "sub_serialized") with {
            ExternalPaymentMethodId = "pm_stable",
        };

        Result result = await processor.ProcessAsync(
            BillingProviderNames.YooKassa,
            "{}",
            webhookEvent,
            inboxEvent: null,
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal($"billing-user:{user.Id.Value:N}", transactionRunner.LastSerializationKey);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenUserCannotBeResolved_ReturnsValidationFailure() {
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(
                BillingProviderNames.YooKassa,
                webhookEvent: new BillingWebhookEventModel(
                    "evt_missing_user",
                    "payment.succeeded",
                    "customer_missing_user",
                    "pay_missing_user",
                    "pm_missing_user",
                    "price_monthly",
                    "monthly",
                    "active",
                    Now,
                    Now.AddMonths(1),
                    CancelAtPeriodEnd: false,
                    CanceledAtUtc: null,
                    TrialStartUtc: null,
                    TrialEndUtc: null,
                    7.99m,
                    "USD",
                    ProviderMetadataJson: null,
                    UserId: null)),
            new FakeUserRepository(),
            new InMemoryBillingSubscriptionRepository(),
            new RecordingBillingPaymentRepository(),
            new RecordingBillingWebhookEventRepository());

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenConcurrentDuplicateInsertDetected_ReturnsSuccessWithoutMutation() {
        var user = User.Create("premium@example.com", "hash");
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository {
            ThrowAlreadyProcessedOnAdd = true,
        };
        var gateway = new FakeBillingProviderGateway(
            BillingProviderNames.YooKassa,
            webhookEvent: new BillingWebhookEventModel(
                "evt_race",
                "payment.succeeded",
                "customer_race",
                "pay_race",
                "pm_race",
                "price_monthly",
                "monthly",
                "active",
                Now,
                Now.AddMonths(1),
                CancelAtPeriodEnd: false,
                CanceledAtUtc: null,
                TrialStartUtc: null,
                TrialEndUtc: null,
                7.99m,
                "USD",
                ProviderMetadataJson: null,
                user.Id.Value));
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            gateway,
            userRepository,
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(subscriptionRepository.Subscriptions);
        Assert.Empty(paymentRepository.Payments);
        Assert.Empty(webhookEventRepository.Events);
        Assert.Equal(0, userRepository.UpdateCount);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenQueueInsertRaces_ReturnsSuccess() {
        var user = User.Create("queued-race@example.com", "hash");
        var webhookEventRepository = new RecordingBillingWebhookEventRepository {
            ThrowAlreadyProcessedOnAdd = true,
        };
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(
                BillingProviderNames.Paddle,
                webhookEvent: CreateWebhookPaymentEvent(user, "evt_queued_race", "sub_queued_race")),
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(),
            new RecordingBillingPaymentRepository(),
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.Paddle, "{}", "signature", QueueOnly: true),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(webhookEventRepository.Events);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task ProcessQueuedBillingWebhook_WhenPaymentInsertRaces_MarksInboxEventProcessed(bool alreadyProcessed) {
        var user = User.Create("queued-payment-race@example.com", "hash");
        var paymentRepository = new RecordingBillingPaymentRepository { ThrowAlreadyExistsOnAdd = true };
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        BillingWebhookEventModel webhookModel = CreateWebhookPaymentEvent(user, "evt_queued_payment_race", "sub_queued_payment_race");
        var inboxEvent = BillingWebhookEvent.CreateReceived(
            BillingProviderNames.Paddle,
            webhookModel.EventId,
            webhookModel.EventType,
            webhookModel.ExternalSubscriptionId,
            Now,
            "{}",
            JsonSerializer.Serialize(webhookModel));
        await webhookEventRepository.AddAsync(inboxEvent);
        if (alreadyProcessed) { inboxEvent.MarkProcessed(Now); }
        var dateTimeProvider = new FixedDateTimeProvider(Now);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(
            CreateSubscriptionSnapshot(user, BillingProviderNames.Paddle, "customer_existing_webhook_payment",
                "sub_queued_payment_race", "pm_existing_webhook_payment", "active", Now, Now.AddMonths(1), "evt_checkout", Now.AddMinutes(-1)));
        var userRepository = new FakeUserRepository(user);
        var processor = new BillingWebhookEventProcessor(
            webhookEventRepository,
            new NoOpBillingTransactionRunner(),
            new BillingWebhookContextResolver(subscriptionRepository, userRepository, paymentRepository),
            new BillingWebhookSubscriptionWriter(subscriptionRepository, dateTimeProvider),
            new BillingWebhookPaymentRecorder(paymentRepository),
            new BillingWebhookPremiumRoleSyncer(
                new BillingAccessService(userRepository, subscriptionRepository, dateTimeProvider),
                new NoOpMarketingConversionRecorder()),
            dateTimeProvider, new BillingCancellationRecorder(
            Substitute.For<IBillingCancellationRepository>(), TimeProvider.System));

        Result result = await processor.ProcessAsync(
            BillingProviderNames.Paddle,
            "{}",
            webhookModel,
            inboxEvent,
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(BillingWebhookEvent.ProcessedStatus, inboxEvent.Status);
    }

    [Theory]
    [InlineData(BillingPaymentKinds.Refund, BillingPaymentKinds.Refund)]
    [InlineData(BillingPaymentKinds.Credit, BillingPaymentKinds.Credit)]
    [InlineData(BillingPaymentKinds.Chargeback, BillingPaymentKinds.Chargeback)]
    [InlineData(BillingPaymentKinds.ChargebackReverse, BillingPaymentKinds.ChargebackReverse)]
    [InlineData(BillingPaymentKinds.CreditReverse, BillingPaymentKinds.CreditReverse)]
    [InlineData("other", BillingPaymentKinds.Adjustment)]
    public async Task BillingWebhookPaymentRecorder_WithFinancialAction_MapsPaymentKind(
        string financialAction,
        string expectedKind) {
        var user = User.Create($"financial-{Guid.NewGuid():N}@example.com", "hash");
        var repository = new RecordingBillingPaymentRepository();
        var recorder = new BillingWebhookPaymentRecorder(repository);
        BillingWebhookEventModel webhookEvent = CreateWebhookPaymentEvent(user, $"evt_{Guid.NewGuid():N}", $"txn_{Guid.NewGuid():N}") with {
            FinancialAction = $" {financialAction.ToUpperInvariant()} ",
        };

        await recorder.AddIfPresentAsync(
            subscription: null,
            user.Id,
            BillingProviderNames.Paddle,
            webhookEvent,
            CancellationToken.None);

        Assert.Equal(expectedKind, Assert.Single(repository.Payments).Kind);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenConcurrentDuplicatePaymentDetected_ReturnsSuccess() {
        var user = User.Create("duplicate-payment@example.com", "hash");
        var paymentRepository = new RecordingBillingPaymentRepository {
            ThrowAlreadyExistsOnAdd = true,
        };
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(
                BillingProviderNames.YooKassa,
                webhookEvent: new BillingWebhookEventModel(
                    "evt_duplicate_payment",
                    "payment.succeeded",
                    "customer_duplicate_payment",
                    "pay_duplicate_payment",
                    "pm_duplicate_payment",
                    "price_monthly",
                    "monthly",
                    "active",
                    Now,
                    Now.AddMonths(1),
                    CancelAtPeriodEnd: false,
                    CanceledAtUtc: null,
                    TrialStartUtc: null,
                    TrialEndUtc: null,
                    7.99m,
                    "USD",
                    ProviderMetadataJson: null,
                    user.Id.Value)),
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(),
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Empty(paymentRepository.Payments);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenWebhookPaymentAlreadyExists_DoesNotAddDuplicatePayment() {
        var user = User.Create("existing-webhook-payment@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.YooKassa,
            "customer_existing_webhook_payment",
            "sub_existing_webhook_payment",
            "pm_existing_webhook_payment",
            "active",
            Now,
            Now.AddMonths(1),
            "evt_previous_webhook_payment",
            Now);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(subscription);
        var existingPayment = BillingPayment.Create(
            user.Id,
            subscription.Id,
            BillingProviderNames.YooKassa,
            "sub_existing_webhook_payment",
            "customer_existing_webhook_payment",
            "sub_existing_webhook_payment",
            "pm_existing_webhook_payment",
            "price_monthly",
            "monthly",
            "active",
            BillingPaymentKinds.Webhook,
            7.99m,
            "USD",
            Now,
            Now.AddMonths(1),
            "evt_existing_payment_record",
            providerMetadataJson: null);
        var paymentRepository = new RecordingBillingPaymentRepository();
        paymentRepository.Payments.Add(existingPayment);
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(
                BillingProviderNames.YooKassa,
                webhookEvent: CreateWebhookPaymentEvent(user, "evt_existing_webhook_payment", "sub_existing_webhook_payment")),
            new FakeUserRepository(user),
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Single(paymentRepository.Payments);
        Assert.Same(existingPayment, paymentRepository.Payments[0]);
        Assert.Single(webhookEventRepository.Events);
    }

    [Fact]
    public async Task ProcessBillingWebhook_WhenParsedEventIsIncomplete_ReturnsValidationFailureWithoutMutation() {
        var user = User.Create("invalid-webhook@example.com", "hash");
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        var gateway = new FakeBillingProviderGateway(
            BillingProviderNames.YooKassa,
            webhookEvent: new BillingWebhookEventModel(
                string.Empty,
                "payment.succeeded",
                "customer_invalid",
                "pay_invalid",
                "pm_invalid",
                "price_monthly",
                "monthly",
                "active",
                Now,
                Now.AddMonths(1),
                CancelAtPeriodEnd: false,
                CanceledAtUtc: null,
                TrialStartUtc: null,
                TrialEndUtc: null,
                7.99m,
                "USD",
                ProviderMetadataJson: null,
                user.Id.Value));
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            gateway,
            userRepository,
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Empty(subscriptionRepository.Subscriptions);
        Assert.Empty(webhookEventRepository.Events);
        Assert.Empty(paymentRepository.Payments);
        Assert.False(user.HasRole(RoleNames.Premium));
    }

    [Theory]
    [InlineData("event-type")]
    [InlineData("customer-id")]
    [InlineData("status")]
    public async Task ProcessBillingWebhook_WhenRequiredEventFieldIsMissing_ReturnsValidationFailure(string missingField) {
        var user = User.Create($"invalid-webhook-{missingField}@example.com", "hash");
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository();
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        var gateway = new FakeBillingProviderGateway(
            BillingProviderNames.YooKassa,
            webhookEvent: new BillingWebhookEventModel(
                "evt_missing_field",
                string.Equals(missingField, "event-type", StringComparison.Ordinal) ? string.Empty : "payment.succeeded",
                string.Equals(missingField, "customer-id", StringComparison.Ordinal) ? " " : "customer_missing_field",
                "pay_missing_field",
                "pm_missing_field",
                "price_monthly",
                "monthly",
                string.Equals(missingField, "status", StringComparison.Ordinal) ? string.Empty : "active",
                Now,
                Now.AddMonths(1),
                CancelAtPeriodEnd: false,
                CanceledAtUtc: null,
                TrialStartUtc: null,
                TrialEndUtc: null,
                7.99m,
                "USD",
                ProviderMetadataJson: null,
                user.Id.Value));
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            gateway,
            userRepository,
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Billing.WebhookValidationFailed", result.Error.Code);
        Assert.Empty(subscriptionRepository.Subscriptions);
        Assert.Empty(webhookEventRepository.Events);
        Assert.Empty(paymentRepository.Payments);
    }

    [Fact]
    public async Task ProcessBillingWebhook_ForManualPremiumUser_DoesNotRemovePremiumRoleOnCanceledSubscription() {
        User user = CreatePremiumUser("manual-premium@example.com");
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.Paddle,
            "customer_manual",
            "sub_manual",
            externalPaymentMethodId: null,
            "active",
            Now.AddDays(-1),
            Now.AddMonths(1),
            "evt_initial",
            Now.AddDays(-1));
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(subscription);
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        var gateway = new FakeBillingProviderGateway(
            BillingProviderNames.Paddle,
            webhookEvent: new BillingWebhookEventModel(
                "evt_canceled",
                "subscription.canceled",
                "customer_manual",
                "sub_manual",
                ExternalPaymentMethodId: null,
                "price_monthly",
                "monthly",
                "canceled",
                Now.AddDays(-1),
                Now,
                CancelAtPeriodEnd: false,
                Now,
                TrialStartUtc: null,
                TrialEndUtc: null,
                Amount: null,
                Currency: null,
                ProviderMetadataJson: null,
                user.Id.Value));
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            gateway,
            userRepository,
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.Paddle, "{}", "signature"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(user.HasRole(RoleNames.Premium));
        Assert.False(subscription.PremiumRoleManagedByBilling);
    }

    [Fact]
    public async Task ProcessBillingWebhook_ForDeletedUserSubscription_StoresEventWithoutGrantingPremiumRole() {
        var user = User.Create("deleted-premium@example.com", "hash");
        user.DeleteAccount(Now.AddDays(-1));
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.YooKassa,
            "customer_deleted",
            "pay_deleted_initial",
            "pm_deleted",
            "past_due",
            Now.AddMonths(-1),
            Now.AddMinutes(-1),
            "evt_deleted_initial",
            Now.AddMonths(-1));
        var userRepository = new FakeUserRepository(user);
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(subscription);
        var paymentRepository = new RecordingBillingPaymentRepository();
        var webhookEventRepository = new RecordingBillingWebhookEventRepository();
        var gateway = new FakeBillingProviderGateway(
            BillingProviderNames.YooKassa,
            webhookEvent: new BillingWebhookEventModel(
                "evt_deleted_active",
                "payment.succeeded",
                "customer_deleted",
                "pay_deleted_active",
                "pm_deleted",
                "price_monthly",
                "monthly",
                "active",
                Now,
                Now.AddMonths(1),
                CancelAtPeriodEnd: false,
                CanceledAtUtc: null,
                TrialStartUtc: null,
                TrialEndUtc: null,
                7.99m,
                "USD",
                ProviderMetadataJson: null,
                user.Id.Value,
                OccurredAtUtc: Now,
                IsAuthoritativeSnapshot: true));
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            gateway,
            userRepository,
            subscriptionRepository,
            paymentRepository,
            webhookEventRepository);

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("active", subscription.Status);
        Assert.Single(webhookEventRepository.Events);
        Assert.Single(paymentRepository.Payments);
        Assert.False(user.HasRole(RoleNames.Premium));
        Assert.False(subscription.PremiumRoleManagedByBilling);
        Assert.Equal(0, userRepository.UpdateCount);
    }

    [Fact]
    public async Task ProcessBillingWebhook_ForDeletedBillingManagedUser_DisablesManagedPremiumFlag() {
        var user = User.Create("deleted-managed-premium@example.com", "hash");
        user.DeleteAccount(Now.AddDays(-1));
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.YooKassa,
            "customer_deleted_managed",
            "pay_deleted_managed_initial",
            "pm_deleted_managed",
            "active",
            Now.AddMonths(-1),
            Now.AddMonths(1),
            "evt_deleted_managed_initial",
            Now.AddMonths(-1));
        subscription.MarkPremiumRoleManagedByBilling(value: true, Now.AddMonths(-1));
        var subscriptionRepository = new InMemoryBillingSubscriptionRepository(subscription);
        ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(
            new FakeBillingProviderGateway(
                BillingProviderNames.YooKassa,
                webhookEvent: new BillingWebhookEventModel(
                    "evt_deleted_managed_canceled",
                    "subscription.canceled",
                    "customer_deleted_managed",
                    "pay_deleted_managed_canceled",
                    "pm_deleted_managed",
                    "price_monthly",
                    "monthly",
                    "canceled",
                    Now.AddMonths(-1),
                    Now,
                    CancelAtPeriodEnd: false,
                    Now,
                    TrialStartUtc: null,
                    TrialEndUtc: null,
                    Amount: null,
                    Currency: null,
                    ProviderMetadataJson: null,
                    user.Id.Value,
                    OccurredAtUtc: Now,
                    IsAuthoritativeSnapshot: true)),
            new FakeUserRepository(user),
            subscriptionRepository,
            new RecordingBillingPaymentRepository(),
            new RecordingBillingWebhookEventRepository());

        Result result = await handler.Handle(
            new ProcessBillingWebhookCommand(BillingProviderNames.YooKassa, "{}", string.Empty),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(subscription.PremiumRoleManagedByBilling);
        Assert.Equal(2, subscriptionRepository.UpdateCount);
    }

    private static ProcessQueuedBillingWebhookCommandHandler CreateInboxHandler(
        IBillingWebhookEventWriteRepository events, IBillingTransactionRunner transactions,
        BillingWebhookEventProcessor processor, TimeProvider timeProvider) =>
        new(events, transactions, processor, timeProvider,
            new BillingWebhookContextResolver(new InMemoryBillingSubscriptionRepository(), new FakeUserRepository()));

}
