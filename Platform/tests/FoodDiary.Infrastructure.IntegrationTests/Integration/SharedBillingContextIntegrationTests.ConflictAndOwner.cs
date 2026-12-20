using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession;
using FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;
using FoodDiary.Modules.Billing.Application.Commands.ProcessQueuedBillingWebhook;
using FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Contracts.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedBillingContextIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(BillingProviderNames.Paddle, "completed")]
    [InlineData(BillingProviderNames.Paddle, "paid")]
    [InlineData(BillingProviderNames.Paddle, "ready")]
    [InlineData(BillingProviderNames.Paddle, null)]
    [InlineData(BillingProviderNames.Stripe, null)]
    public async Task ActivationConflict_SurvivesSettlementAnotherAgreementAndRestartAsync(string provider, string? firstStatus) {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        User user = await AddBillingOwnerAsync(db);
        var subscription = BillingSubscription.CreatePending(user.Id, provider, "customer", "annual", "yearly");
        db.BillingSubscriptions.Add(subscription);
        db.BillingPayments.Add(BillingPayment.Create(user.Id, subscription.Id, provider, "first", "customer",
            externalSubscriptionId: null, externalPaymentMethodId: null, "price", "monthly",
            BillingSubscription.PendingCheckoutStatus, BillingPaymentKinds.Checkout, amount: null, currency: null,
            currentPeriodStartUtc: null, currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null));
        await db.SaveChangesAsync();
        string connection = db.Database.GetConnectionString()!;
        DateTime at = DateTime.UtcNow.AddMinutes(5);
        BillingWebhookEventModel activation = WorkflowWebhook(user, "activate-A", "A", at) with {
            EventType = provider is BillingProviderNames.Stripe ? "customer.subscription.created" : "subscription.activated",
            ExternalCustomerId = "customer",
            ExternalPaymentMethodId = null,
            Amount = null,
            Currency = null,
            IsAuthoritativeSnapshot = provider is BillingProviderNames.Stripe,
        };
        string status = firstStatus ?? "completed";
        BillingWebhookEventModel transaction = activation with {
            EventType = $"transaction.{status}",
            EventId = "payment-A",
            ExternalPaymentId = "first",
            RelatedTransactionId = "first",
            ExternalSubscriptionId = status is "completed" ? "A" : null,
            Status = status,
            Amount = 299m,
            Currency = "USD",
            UpdatesSubscription = false,
        };
        if (firstStatus is not null) {
            ResultAssert.Success(await DeliverInboxEventAsync(connection, provider, transaction, at));
            Assert.Equal(BillingPaymentKinds.Transaction, (await db.BillingPayments.AsNoTracking().SingleAsync()).Kind);
        }

        ResultAssert.Failure(await DeliverInboxEventAsync(connection, provider, activation, at), "Billing.WebhookProcessingFailed");
        Assert.Equal(BillingSubscription.PendingCheckoutStatus, (await db.BillingSubscriptions.AsNoTracking().SingleAsync()).Status);
        Assert.False(await db.UserRoles.AnyAsync(role => role.UserId == user.Id));
        if (firstStatus is null && provider is BillingProviderNames.Paddle) {
            ResultAssert.Success(await DeliverInboxEventAsync(connection, provider, transaction, at.AddMinutes(1)));
        }
        BillingWebhookEventModel competing = activation with {
            EventId = "activate-B",
            ExternalSubscriptionId = "B",
            ExternalPriceId = "annual",
            Plan = "yearly",
            OccurredAtUtc = at.AddMinutes(-1),
            CurrentPeriodEndUtc = at.AddYears(1),
        };
        ResultAssert.Success(await DeliverInboxEventAsync(connection, provider, competing, at.AddMinutes(2)));
        ResultAssert.Success(await DeliverInboxEventAsync(connection, provider, activation, at.AddMinutes(5)));
        BillingSubscription current = await db.BillingSubscriptions.AsNoTracking().SingleAsync();
        Assert.Equal("active", current.Status);
        Assert.Equal("B", current.ExternalSubscriptionId);
        Assert.Equal("yearly", current.Plan);
        BillingWebhookEvent conflict = await db.BillingWebhookEvents.AsNoTracking().SingleAsync(e => e.EventId == activation.EventId);
        Assert.Equal(BillingWebhookEvent.FailedStatus, conflict.Status);
        Assert.Equal("A", conflict.ExternalObjectId);
        Assert.NotNull(conflict.ParsedEventJson);
        Assert.False(conflict.CanProcessAt(at.AddDays(1)));
        Assert.False(await CanPurgeBillingOwnerAsync(connection, user));
        await VerifyAgreementReservationAsync(connection, provider, user, activation, conflict);
        Assert.True(await CanPurgeBillingOwnerAsync(connection, user));
    }

    private async Task VerifyAgreementReservationAsync(string connection, string provider, User user,
        BillingWebhookEventModel activation, BillingWebhookEvent conflict) {
        await using FoodDiaryDbContext scope = databaseFixture.CreateDbContext(connection);
        await using ServiceProvider services = CreateProvider(scope, includeUsers: true);
        ISender users = CreateBillingProfiles(services);
        IUserBillingProfileReadModelRepository profiles = services.GetRequiredService<IUserBillingProfileReadModelRepository>();
        UserBillingProfileModel? profile = await profiles.GetBillingProfileIncludingDeletedAsync(user.Id, CancellationToken.None);
        Assert.NotNull(profile);
        users.Send(Arg.Any<GetUserBillingProfileQuery>(), Arg.Any<CancellationToken>()).Returns(Result.Success(profile));
        IBillingProviderGatewayAccessor gateways = Substitute.For<IBillingProviderGatewayAccessor>();
        IBillingProviderGateway gateway = Substitute.For<IBillingProviderGateway>();
        gateway.Provider.Returns(provider);
        gateways.GetProviderOrDefault(provider).Returns(gateway);
        IBillingSubscriptionWriteRepository subscriptions = services.GetRequiredService<IBillingSubscriptionWriteRepository>();
        IBillingPaymentWriteRepository payments = services.GetRequiredService<IBillingPaymentWriteRepository>();
        IBillingTransactionRunner transactions = services.GetRequiredService<IBillingTransactionRunner>();
        IBillingWebhookEventReadRepository inbox = services.GetRequiredService<IBillingWebhookEventReadRepository>();
        var checkout = new CreateCheckoutSessionCommandHandler(users, subscriptions, payments, gateways, TimeProvider.System,
            services.GetRequiredService<IBillingCheckoutLock>(), transactions, inbox);
        ResultAssert.Failure(await checkout.Handle(new CreateCheckoutSessionCommand(user.Id.Value, "monthly", provider), CancellationToken.None),
            "Billing.CheckoutAlreadyInProgress");
        await gateway.DidNotReceive().CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>());

        IBillingWebhookEventWriteRepository events = services.GetRequiredService<IBillingWebhookEventWriteRepository>();
        Assert.Empty(await events.GetPendingAsync(10, CancellationToken.None));
        var resolver = new BillingWebhookContextResolver(subscriptions, users, payments);
        string owner = await resolver.GetSerializationKeyAsync(provider, activation, CancellationToken.None);
        await transactions.ExecuteSerializedAsync(owner, async token => {
            BillingWebhookEvent? receipt = await events.GetByIdForUpdateAsync(conflict.TypedId, token);
            Assert.NotNull(receipt);
            DateTime reconciled = receipt.ReceivedAtUtc.AddHours(1);
            Assert.Throws<InvalidOperationException>(() => receipt.ResolveQuarantine(reconciled, "B"));
            Assert.NotNull(receipt.ParsedEventJson);
            receipt.ResolveQuarantine(reconciled, "A");
            await events.UpdateAsync(receipt, token);
        }, CancellationToken.None);
        Assert.False(await inbox.HasPendingActivationAsync(provider, "customer", CancellationToken.None));
    }

    [RequiresDockerTheory]
    [InlineData(true, true)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(false, false)]
    public async Task ClosedRenewal_ConvergesAcrossGetWebhookAndRestorationAsync(bool webhookFirst, bool deleted) {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        const string provider = BillingProviderNames.YooKassa;
        DateTime start = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime;
        User user = await AddBillingOwnerAsync(db);
        db.BillingSubscriptions.Add(CreateDueSubscription(user, start));
        await db.SaveChangesAsync();
        string connection = db.Database.GetConnectionString()!;
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(provider);
        var pending = new BillingRecurringPaymentModel("R", "method", "price", "monthly", "pending",
            CurrentPeriodStartUtc: null, CurrentPeriodEndUtc: null,
            "yookassa-renewal:R:pending", 299m, "RUB", ProviderMetadataJson: null, OccurredAtUtc: start);
        gateway.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(pending));
        await RunRenewalAsync(connection, gateway, start);
        if (deleted) {
            user.DeleteAccount(start.AddMinutes(1));
        } else {
            user.Deactivate(start.AddMinutes(1));
        }
        await db.SaveChangesAsync();
        DateTime settled = start.AddHours(2);
        BillingWebhookEventModel observation = WorkflowWebhook(user, "payment.succeeded:R", "R", start) with {
            IsRenewal = true,
            ExternalPaymentMethodId = "method",
            OccurredAtUtc = settled,
        };
        gateway.GetRecurringPaymentAsync("R", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(async _ => {
                if (webhookFirst) {
                    ResultAssert.Success(await DeliverInboxEventAsync(connection, provider, observation, settled));
                }
                return Result.Success(pending with {
                    Status = "active",
                    CurrentPeriodStartUtc = start,
                    CurrentPeriodEndUtc = start.AddMonths(1),
                    EventId = "yookassa-renewal:R:succeeded",
                    OccurredAtUtc = settled,
                });
            });
        await RunRenewalAsync(connection, gateway, settled);
        await gateway.Received(1).GetRecurringPaymentAsync("R", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
        if (!webhookFirst) {
            ResultAssert.Success(await DeliverInboxEventAsync(connection, provider, observation, settled));
        }
        await AssertClosedAsync();
        user.Restore(settled.AddMinutes(1));
        await db.SaveChangesAsync();
        ResultAssert.Success(await DeliverInboxEventAsync(connection, provider,
            observation with { EventId = "reconfirmed:R" }, settled.AddMinutes(2)));
        await RunRenewalAsync(connection, gateway, start.AddMonths(1).AddMinutes(1));
        await AssertClosedAsync();
        await gateway.Received(1).CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());

        async Task AssertClosedAsync() {
            BillingSubscription current = await db.BillingSubscriptions.AsNoTracking().SingleAsync();
            Assert.Equal("canceled", current.Status);
            Assert.Null(current.NextBillingAttemptUtc);
            Assert.Null(current.RenewalAttemptKey);
            Assert.False(await db.UserRoles.AnyAsync(role => role.UserId == user.Id));
            BillingPayment payment = await db.BillingPayments.AsNoTracking().SingleAsync();
            Assert.Equal("R", payment.ExternalPaymentId);
            Assert.Equal("active", payment.Status);
            Assert.Equal(299m, payment.Amount);
            Assert.Equal("RUB", payment.Currency);
            Assert.Equal(start.AddMonths(1), payment.CurrentPeriodEndUtc);
            Assert.True(await CanPurgeBillingOwnerAsync(connection, user));
        }
    }

    private static async Task<User> AddBillingOwnerAsync(FoodDiaryDbContext db) {
        var user = User.Create("billing-owner@example.test", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        db.Users.Add(user);
        if (!await db.Roles.AnyAsync(role => role.Name == RoleNames.Premium)) {
            db.Roles.Add(Role.Create(RoleNames.Premium));
        }
        return user;
    }

    private static BillingSubscription CreateDueSubscription(User user, DateTime start) {
        const string provider = BillingProviderNames.YooKassa;
        var subscription = BillingSubscription.CreatePending(user.Id, provider, user.Id.Value.ToString(), "price", "monthly");
        subscription.ApplyProviderSnapshot(provider, "agreement", "method", "price", "monthly", "active",
            start.AddMonths(-1), start.AddMinutes(-5), cancelAtPeriodEnd: false, canceledAtUtc: null,
            trialStartUtc: null, trialEndUtc: null, "before", start.AddMonths(-1), webhookOccurredAtUtc: start.AddMonths(-1));
        subscription.MarkPremiumRoleManagedByBilling(value: true, start.AddMonths(-1));
        return subscription;
    }

    private async Task RunRenewalAsync(string connection, IBillingRecurringProviderGateway gateway, DateTime at) {
        await using FoodDiaryDbContext scope = databaseFixture.CreateDbContext(connection);
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(at));
        await using ServiceProvider services = CreateProvider(scope, includeUsers: true, clock);
        IBillingSubscriptionWriteRepository subscriptions = services.GetRequiredService<IBillingSubscriptionWriteRepository>();
        ISender profiles = CreateBillingProfiles(services);
        var handler = new RenewDueSubscriptionsCommandHandler(subscriptions, services.GetRequiredService<IBillingPaymentWriteRepository>(),
            profiles, services.GetRequiredService<IBillingTransactionRunner>(), [gateway], new BillingAccessService(profiles, subscriptions, clock), clock);
        await handler.Handle(new RenewDueSubscriptionsCommand(gateway.Provider, 10), CancellationToken.None);
    }

    private async Task<Result> DeliverInboxEventAsync(string connection, string provider, BillingWebhookEventModel observation, DateTime at) {
        await using FoodDiaryDbContext scope = databaseFixture.CreateDbContext(connection);
        BillingWebhookEvent? queued = await scope.BillingWebhookEvents.SingleOrDefaultAsync(e => e.EventId == observation.EventId);
        if (queued is null) {
            queued = BillingWebhookEvent.CreateReceived(provider, observation.EventId, observation.EventType,
                observation.GetExternalObjectId(), at, "{}", JsonSerializer.Serialize(observation));
            scope.BillingWebhookEvents.Add(queued);
            await scope.SaveChangesAsync();
        }
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(at));
        await using ServiceProvider services = CreateProvider(scope, includeUsers: true, clock);
        ISender users = CreateBillingProfiles(services);
        var resolver = new BillingWebhookContextResolver(services.GetRequiredService<IBillingSubscriptionWriteRepository>(), users,
            services.GetRequiredService<IBillingPaymentWriteRepository>());
        var handler = new ProcessQueuedBillingWebhookCommandHandler(services.GetRequiredService<IBillingWebhookEventWriteRepository>(),
            services.GetRequiredService<IBillingTransactionRunner>(), WorkflowProcessor(services, users, Substitute.For<ISender>()), clock, resolver);
        return await handler.Handle(new ProcessQueuedBillingWebhookCommand(queued.Id), CancellationToken.None);
    }
}
