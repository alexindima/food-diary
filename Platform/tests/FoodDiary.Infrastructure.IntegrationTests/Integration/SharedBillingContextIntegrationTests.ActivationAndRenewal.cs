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
using FoodDiary.Modules.Billing.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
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
    [InlineData(BillingProviderNames.Stripe, false)]
    [InlineData(BillingProviderNames.Paddle, true)]
    [InlineData(BillingProviderNames.Stripe, true)]
    [InlineData(BillingProviderNames.Paddle, false)]
    public async Task AcceptedActivation_OutlivesCompetingCheckoutAndInboxRestartAsync(string provider, bool duringHttp) {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("queued-activation@example.test", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        db.Users.Add(user);
        if (!await db.Roles.AnyAsync(role => role.Name == RoleNames.Premium)) {
            db.Roles.Add(Role.Create(RoleNames.Premium));
        }
        db.BillingSubscriptions.Add(BillingSubscription.CreatePending(user.Id, provider, "customer", "price", "monthly"));
        await db.SaveChangesAsync();
        string connection = db.Database.GetConnectionString()!;
        DateTimeOffset now = DateTimeOffset.UtcNow;
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(now.AddMinutes(17));
        IBillingProviderGatewayAccessor gateways = Substitute.For<IBillingProviderGatewayAccessor>();
        IBillingProviderGateway gateway = Substitute.For<IBillingProviderGateway>();
        gateway.Provider.Returns(provider);
        gateways.GetProviderOrDefault(provider).Returns(gateway);
        BillingWebhookEventModel activation = WorkflowWebhook(user, "activation", "agreement", now.AddMinutes(2).UtcDateTime) with {
            EventType = provider is BillingProviderNames.Stripe ? "customer.subscription.created" : "subscription.activated",
            ExternalCustomerId = "customer",
            ExternalPaymentMethodId = null,
            Amount = null,
            Currency = null,
            IsAuthoritativeSnapshot = provider is BillingProviderNames.Stripe,
        };
        gateway.ParseWebhookEventAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success<BillingWebhookEventModel?>(activation));

        async Task AcceptAsync() {
            await using FoodDiaryDbContext scope = databaseFixture.CreateDbContext(connection);
            await using ServiceProvider services = CreateProvider(scope, includeUsers: true, clock);
            var ingress = new ProcessBillingWebhookCommandHandler(gateways,
                services.GetRequiredService<IBillingWebhookEventWriteRepository>(), services.GetRequiredService<IBillingTransactionRunner>(),
                WorkflowProcessor(services, CreateBillingProfiles(services), Substitute.For<ISender>()), clock);
            ResultAssert.Success(await ingress.Handle(new ProcessBillingWebhookCommand(provider, "{}", "signature", QueueOnly: true), CancellationToken.None));
        }

        if (!duringHttp) {
            await AcceptAsync();
        }
        gateway.CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>()).Returns(async _ => {
            await AcceptAsync();
            return Result.Success(new BillingCheckoutSessionModel("second", "https://example.test", "customer", "annual", "yearly"));
        });

        await using (FoodDiaryDbContext scope = databaseFixture.CreateDbContext(connection)) {
            await using ServiceProvider services = CreateProvider(scope, includeUsers: true, clock);
            ISender users = CreateBillingProfiles(services);
            IUserBillingProfileReadModelRepository profiles = services.GetRequiredService<IUserBillingProfileReadModelRepository>();
            UserBillingProfileModel? profile = await profiles.GetBillingProfileIncludingDeletedAsync(user.Id, CancellationToken.None);
            Assert.NotNull(profile);
            users.Send(Arg.Any<GetUserBillingProfileQuery>(), Arg.Any<CancellationToken>()).Returns(Result.Success(profile));
            var checkout = new CreateCheckoutSessionCommandHandler(users, services.GetRequiredService<IBillingSubscriptionWriteRepository>(),
                services.GetRequiredService<IBillingPaymentWriteRepository>(), gateways, clock, services.GetRequiredService<IBillingCheckoutLock>(),
                services.GetRequiredService<IBillingTransactionRunner>(), services.GetRequiredService<IBillingWebhookEventReadRepository>());
            ResultAssert.Failure(await checkout.Handle(new CreateCheckoutSessionCommand(user.Id.Value, "yearly", provider), CancellationToken.None),
                "Billing.CheckoutAlreadyInProgress");
        }
        await gateway.Received(duringHttp ? 1 : 0).CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>());
        Assert.False(await db.BillingPayments.AnyAsync());
        Assert.False(await CanPurgeBillingOwnerAsync(connection, user));
        BillingWebhookEvent queued = await db.BillingWebhookEvents.AsNoTracking().SingleAsync();
        await using (FoodDiaryDbContext scope = databaseFixture.CreateDbContext(connection)) {
            await using ServiceProvider services = CreateProvider(scope, includeUsers: true, clock);
            ISender users = CreateBillingProfiles(services);
            var resolver = new BillingWebhookContextResolver(services.GetRequiredService<IBillingSubscriptionWriteRepository>(), users,
                services.GetRequiredService<IBillingPaymentWriteRepository>());
            var handler = new ProcessQueuedBillingWebhookCommandHandler(services.GetRequiredService<IBillingWebhookEventWriteRepository>(),
                services.GetRequiredService<IBillingTransactionRunner>(), WorkflowProcessor(services, users, Substitute.For<ISender>()), clock, resolver);
            ResultAssert.Success(await handler.Handle(new ProcessQueuedBillingWebhookCommand(queued.Id), CancellationToken.None));
            Assert.False(await services.GetRequiredService<IBillingWebhookEventReadRepository>()
                .HasPendingActivationAsync(provider, "customer", CancellationToken.None));
        }
        Assert.True(await CanPurgeBillingOwnerAsync(connection, user));
        BillingSubscription result = await db.BillingSubscriptions.AsNoTracking().SingleAsync();
        Assert.Equal("active", result.Status);
        Assert.Equal("monthly", result.Plan);
        Assert.Equal("agreement", result.ExternalSubscriptionId);
        Assert.True(await db.UserRoles.AnyAsync(role => role.UserId == user.Id));
    }

    [RequiresDockerFact]
    public async Task LateActivation_RequiresAnOpenCheckoutForTheSameCustomerPlanAndPeriodAsync() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        const string provider = BillingProviderNames.Stripe;
        var user = User.Create("late-activation@example.test", "hash");
        var subscription = BillingSubscription.CreatePending(user.Id, provider, "customer", "annual_price", "yearly");
        db.Users.Add(user);
        db.BillingSubscriptions.Add(subscription);
        var invoice = BillingPayment.Create(user.Id, subscription.Id, provider, "first", "customer",
            externalSubscriptionId: null, externalPaymentMethodId: null, "monthly_price", "monthly",
            BillingSubscription.PendingCheckoutStatus, BillingPaymentKinds.Checkout, amount: null, currency: null,
            currentPeriodStartUtc: null, currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null);
        db.BillingPayments.Add(invoice);
        await db.SaveChangesAsync();
        var payments = new BillingPaymentRepository(db.BillingPayments);
        Task<bool> HasCheckoutAsync(string customer, string plan, DateTime? since = null) =>
            payments.HasActivationEvidenceAsync(user.Id, subscription.TypedId, provider, customer, plan, "agreement", since, CancellationToken.None);
        Assert.True(await HasCheckoutAsync("customer", "monthly"));
        Assert.True(await HasCheckoutAsync("customer", "monthly", invoice.CreatedOnUtc.AddMinutes(-1)));
        Assert.False(await HasCheckoutAsync("customer", "monthly", invoice.CreatedOnUtc.AddMinutes(1)));
        Assert.False(await HasCheckoutAsync("customer", "yearly"));
        Assert.False(await HasCheckoutAsync("other", "monthly"));

        foreach (string source in new[] { BillingProviderNames.Stripe, BillingProviderNames.Paddle }) {
            db.BillingPayments.Add(BillingPayment.Create(user.Id, subscription.Id, source, "invoice", "customer",
                "agreement", externalPaymentMethodId: null, "annual_price", "yearly", "completed", BillingPaymentKinds.Transaction,
                299m, "USD", currentPeriodStartUtc: null, currentPeriodEndUtc: null, "transaction", providerMetadataJson: null));
        }
        await db.SaveChangesAsync();
        Assert.False(await HasCheckoutAsync("customer", "yearly"));
        Task<bool> HasPaddleEvidenceAsync(string agreement) => payments.HasActivationEvidenceAsync(user.Id, subscription.TypedId,
            BillingProviderNames.Paddle, "customer", "yearly", agreement, sinceUtc: null, CancellationToken.None);
        Assert.True(await HasPaddleEvidenceAsync("agreement"));
        Assert.False(await HasPaddleEvidenceAsync("different"));
    }

    [RequiresDockerFact]
    public async Task ActivationFilter_OnlyReservesThisCustomerAndProviderUntilProcessedAsync() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        const string provider = BillingProviderNames.Paddle;
        DateTime now = DateTime.UtcNow;
        var user = User.Create("inbox@example.test", "hash");
        BillingWebhookEventModel model = WorkflowWebhook(user, "event", "agreement", now) with {
            ExternalCustomerId = "customer",
            Status = "trialing",
            EventType = "subscription.trialing",
        };
        BillingWebhookEvent Receipt(BillingWebhookEventModel observation) =>
            BillingWebhookEvent.CreateReceived(provider, observation.EventId, observation.EventType, "agreement", now, "{}", JsonSerializer.Serialize(observation));
        var repository = new BillingWebhookEventRepository(db.BillingWebhookEvents);
        db.BillingWebhookEvents.Add(Receipt(model with { EventId = "invoice", UpdatesSubscription = false }));
        await db.SaveChangesAsync();
        Assert.False(await repository.HasPendingActivationAsync(provider, "customer", CancellationToken.None));
        BillingWebhookEvent activation = Receipt(model);
        activation.MarkFailed(now.AddSeconds(1), "retry");
        db.BillingWebhookEvents.Add(activation);
        await db.SaveChangesAsync();
        Assert.True(await repository.HasPendingActivationAsync(provider, "customer", CancellationToken.None));
        Assert.False(await repository.HasPendingActivationAsync(provider, "another", CancellationToken.None));
        Assert.False(await repository.HasPendingActivationAsync(BillingProviderNames.Stripe, "customer", CancellationToken.None));
    }

    [RequiresDockerTheory]
    [InlineData("deleted")]
    [InlineData("deactivated")]
    [InlineData("pending")]
    [InlineData("control")]
    public async Task Renewal_OnlyOutstandingProviderWorkBlocksPurgeAcrossRestartsAsync(string mode) {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        const string provider = BillingProviderNames.YooKassa;
        DateTime start = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime;
        var user = User.Create("renewal@example.test", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        db.Users.Add(user);
        if (!await db.Roles.AnyAsync(role => role.Name == RoleNames.Premium)) {
            db.Roles.Add(Role.Create(RoleNames.Premium));
        }
        var subscription = BillingSubscription.CreatePending(user.Id, provider, "customer", "price", "monthly");
        subscription.ApplyProviderSnapshot(provider, "agreement", "method", "price", "monthly", "active",
            start.AddMonths(-1), start.AddMinutes(-5), cancelAtPeriodEnd: false, canceledAtUtc: null,
            trialStartUtc: null, trialEndUtc: null, "before", start.AddMonths(-1),
            webhookOccurredAtUtc: start.AddMonths(-1));
        subscription.MarkPremiumRoleManagedByBilling(value: true, start.AddMonths(-1));
        db.BillingSubscriptions.Add(subscription);
        if (mode is "deleted") {
            user.DeleteAccount(start);
        } else if (mode is "deactivated") {
            user.Deactivate(start);
        }
        await db.SaveChangesAsync();
        string connection = db.Database.GetConnectionString()!;
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(provider);
        var pending = new BillingRecurringPaymentModel("R", "method", "price", "monthly", "pending",
            CurrentPeriodStartUtc: null, CurrentPeriodEndUtc: null,
            "yookassa-renewal:R:pending", 299m, "RUB", ProviderMetadataJson: null, OccurredAtUtc: start);
        BillingRecurringPaymentModel success = pending with {
            Status = "active",
            CurrentPeriodStartUtc = start,
            CurrentPeriodEndUtc = start.AddMonths(1),
            EventId = "yookassa-renewal:R:succeeded",
            OccurredAtUtc = start.AddHours(3),
        };
        gateway.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(pending));
        gateway.GetRecurringPaymentAsync("R", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(pending), Result.Success(success));

        async Task RunAsync(DateTime at) {
            await using FoodDiaryDbContext scope = databaseFixture.CreateDbContext(connection);
            TimeProvider clock = Substitute.For<TimeProvider>();
            clock.GetUtcNow().Returns(new DateTimeOffset(at));
            await using ServiceProvider services = CreateProvider(scope, includeUsers: true, clock);
            IBillingSubscriptionWriteRepository subscriptions = services.GetRequiredService<IBillingSubscriptionWriteRepository>();
            ISender profiles = CreateBillingProfiles(services);
            var handler = new RenewDueSubscriptionsCommandHandler(subscriptions, services.GetRequiredService<IBillingPaymentWriteRepository>(),
                profiles, services.GetRequiredService<IBillingTransactionRunner>(), [gateway], new BillingAccessService(profiles, subscriptions, clock), clock);
            await handler.Handle(new RenewDueSubscriptionsCommand(provider, 10), CancellationToken.None);
        }

        Assert.True(await CanPurgeBillingOwnerAsync(connection, user));
        await RunAsync(start);
        bool dispatched = mode is "pending" or "control";
        if (mode is "pending") {
            user.DeleteAccount(start.AddMinutes(1));
            await db.SaveChangesAsync();
        }
        await RunAsync(start.AddHours(2));
        Assert.Equal(!dispatched, await CanPurgeBillingOwnerAsync(connection, user));
        if (dispatched) {
            Assert.Equal("pending", (await db.BillingPayments.AsNoTracking().SingleAsync()).Status);
            Assert.NotNull((await db.BillingSubscriptions.AsNoTracking().SingleAsync()).NextBillingAttemptUtc);
        }
        await RunAsync(start.AddHours(5));
        await gateway.Received(dispatched ? 1 : 0).CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
        await gateway.Received(dispatched ? 2 : 0).GetRecurringPaymentAsync("R", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
        BillingSubscription state = await db.BillingSubscriptions.AsNoTracking().SingleAsync();
        BillingPayment? payment = await db.BillingPayments.AsNoTracking().SingleOrDefaultAsync();
        Assert.Equal(dispatched ? "active" : null, payment?.Status);
        Assert.Equal(mode is "control" ? "active" : "canceled", state.Status);
        Assert.Null(state.RenewalAttemptKey);
        Assert.Equal(mode is "control", await db.UserRoles.AnyAsync(role => role.UserId == user.Id));
        Assert.True(await CanPurgeBillingOwnerAsync(connection, user));
    }

    private async Task<bool> CanPurgeBillingOwnerAsync(string connection, User user) {
        await using FoodDiaryDbContext scope = databaseFixture.CreateDbContext(connection);
        await using ServiceProvider services = CreateProvider(scope, includeUsers: true);
        IUserPurgeGuard guard = services.GetServices<IUserPurgeGuard>().Single(g => g.GetType().Name is "BillingUserPurgeGuard");
        bool? allowed = null;
        await services.GetRequiredService<IBillingTransactionRunner>().ExecuteAsync(
            async ct => allowed = await guard.CanPurgeAsync(user.Id, ct), CancellationToken.None);
        return allowed!.Value;
    }
}
