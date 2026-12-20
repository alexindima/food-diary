using System.Text.Json;
using System.Globalization;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession;
using FoodDiary.Modules.Billing.Application.Commands.ProcessTelegramStarsUpdate;
using FoodDiary.Modules.Billing.Application.Commands.RecoverStarsRefundCancellation;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.ValueObjects;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Commands.EnsureUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Commands.RemoveUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Modules.Users.Contracts.Commands.ReserveBillingAccount;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using FoodDiary.Modules.Users.Contracts.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedBillingContextIntegrationTests {
    [RequiresDockerFact]
    public async Task Stars_ApprovedInvoiceSurvivesExpiryRestartAndDuplicateChargeAsync() {
        await using FoodDiaryDbContext db = await databaseFixture.CreateDbContextAsync();
        var user = User.CreateTelegram(123, "synthetic");
        if (!await db.Roles.AnyAsync(role => role.Name == RoleNames.Premium)) {
            db.Roles.Add(Role.Create(RoleNames.Premium));
        }
        db.Users.Add(user);
        await db.SaveChangesAsync();
        string connection = db.Database.GetConnectionString()!;
        string customer = "123:" + user.Id.Value.ToString("N", CultureInfo.InvariantCulture);
        const string provider = BillingProviderNames.TelegramStars;
        IBillingProviderGateway gateway = Substitute.For<IBillingProviderGateway>();
        IBillingProviderGatewayAccessor gateways = Substitute.For<IBillingProviderGatewayAccessor>();
        gateway.Provider.Returns(provider);
        gateways.GetProviderOrDefault(provider).Returns(gateway);
        gateway.CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(new BillingCheckoutSessionModel("invoice", "https://t.me/$invoice", customer,
                "stars_30d_500", "monthly", 500, "XTR", SubscriptionPeriodSeconds: 2592000)));
        TimeProvider clock = Substitute.For<TimeProvider>();
        DateTime now = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime;
        clock.GetUtcNow().Returns(new DateTimeOffset(now));

        async Task<Result<BillingCheckoutSessionModel>> CheckoutAsync(string key) {
            await using FoodDiaryDbContext scope = databaseFixture.CreateDbContext(connection);
            await using ServiceProvider services = CreateProvider(scope, includeUsers: true, clock);
            ISender sender = Substitute.For<ISender>();
            IUserBillingProfileReadModelRepository profiles = services.GetRequiredService<IUserBillingProfileReadModelRepository>();
            UserBillingProfileModel? profile = await profiles.GetBillingProfileIncludingDeletedAsync(user.Id, CancellationToken.None);
            Assert.NotNull(profile);
            sender.Send(Arg.Any<GetUserBillingProfileQuery>(), Arg.Any<CancellationToken>()).Returns(Result.Success(profile));
            var handler = new CreateCheckoutSessionCommandHandler(sender, services.GetRequiredService<IBillingSubscriptionWriteRepository>(),
                services.GetRequiredService<IBillingPaymentWriteRepository>(), gateways, clock, services.GetRequiredService<IBillingCheckoutLock>(),
                services.GetRequiredService<IBillingTransactionRunner>(),
                services.GetRequiredService<IBillingWebhookEventReadRepository>());
            return await handler.Handle(new CreateCheckoutSessionCommand(user.Id.Value, "monthly", provider, key), CancellationToken.None);
        }

        async Task<TelegramStarsUpdateResultModel> DeliverAsync(TelegramStarsUpdateModel model) {
            await using FoodDiaryDbContext scope = databaseFixture.CreateDbContext(connection);
            await using ServiceProvider services = CreateProvider(scope, includeUsers: true, clock);
            return ResultAssert.Success(await CreateStarsHandler(services, clock).Handle(new ProcessTelegramStarsUpdateCommand(model), CancellationToken.None));
        }

        ResultAssert.Success(await CheckoutAsync("first"));
        clock.GetUtcNow().Returns(new DateTimeOffset(now.AddSeconds(1)));
        Assert.True((await DeliverAsync(new TelegramStarsUpdateModel(10, 123, "pre_checkout", "invoice", "XTR", 500))).CheckoutApproved);
        await using ServiceProvider guardScope = CreateProvider(db, includeUsers: true, clock);
        IBillingSettlementReadRepository settlements = guardScope.GetRequiredService<IBillingSettlementReadRepository>();
        Assert.True(await settlements.HasUnsettledPaymentAsync(user.Id, CancellationToken.None));
        clock.GetUtcNow().Returns(new DateTimeOffset(now.AddMinutes(16)));
        ResultAssert.Failure(await CheckoutAsync("replacement"), "Billing.CheckoutAlreadyInProgress");
        await gateway.Received(1).CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>());
        Assert.False(await db.UserRoles.AnyAsync(row => row.UserId == user.Id));

        DateTime paid = now.AddSeconds(3);
        var payment = new TelegramStarsUpdateModel(20, 123, "payment", "invoice", "XTR", 500, "first_charge",
            paid.AddDays(30), paid, IsRecurring: true, IsFirstRecurring: true);
        clock.GetUtcNow().Returns(new DateTimeOffset(now.AddMinutes(17)));
        Assert.Equal(TelegramStarsUpdateResultModel.UpdateProcessed, await DeliverAsync(payment));
        Assert.Equal(TelegramStarsUpdateResultModel.UpdateProcessed, await DeliverAsync(payment));

        BillingSubscription subscription = await db.BillingSubscriptions.AsNoTracking().SingleAsync();
        Assert.Equal("invoice", subscription.ExternalSubscriptionId);
        Assert.False(await settlements.HasUnsettledPaymentAsync(user.Id, CancellationToken.None));
        Assert.Equal("active", subscription.Status);
        Assert.Equal(2, await db.BillingPayments.CountAsync());
        Assert.Equal(paid.AddDays(30), (await db.Users.AsNoTracking().SingleAsync(row => row.Id == user.Id)).PremiumAccessEndsAtUtc);
        Assert.True(await db.UserRoles.AnyAsync(row => row.UserId == user.Id));
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Stars_QuarantineSurvivesRedeliveryAndReplayAndRefundIsDiscoverableAfterRestartAsync(bool refundBeforeRenewal) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        await using ServiceProvider first = CreateProvider(context, includeUsers: true);
        DateTime now = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime;
        var payment = new TelegramStarsUpdateModel(20, 123, "payment", "late_invoice", "XTR", 500, "first_charge",
            now.AddDays(30), now, IsRecurring: true, IsFirstRecurring: true);
        var command = new ProcessTelegramStarsUpdateCommand(payment);
        ProcessTelegramStarsUpdateCommandHandler firstHandler = CreateStarsHandler(first);
        ResultAssert.Failure(await firstHandler.Handle(command, CancellationToken.None), "Billing.TelegramUpdateQuarantined");
        await using FoodDiaryDbContext fresh = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);
        await using ServiceProvider second = CreateProvider(fresh, includeUsers: true);
        ProcessTelegramStarsUpdateCommandHandler handler = CreateStarsHandler(second);
        ResultAssert.Failure(await handler.Handle(command, CancellationToken.None), "Billing.TelegramUpdateQuarantined");
        BillingWebhookEvent held = await fresh.BillingWebhookEvents.AsNoTracking().SingleAsync();
        Assert.Equal(BillingWebhookEvent.MaximumAttempts, held.AttemptCount);
        Assert.Empty(await second.GetRequiredService<IBillingWebhookEventWriteRepository>().GetPendingAsync(100));

        var user = User.CreateTelegram(123, "synthetic");
        if (!await fresh.Roles.AnyAsync(role => role.Name == RoleNames.Premium)) {
            fresh.Roles.Add(Role.Create(RoleNames.Premium));
        }
        fresh.Users.Add(user);
        string customer = "123:" + user.Id.Value.ToString("N", CultureInfo.InvariantCulture);
        var subscription = BillingSubscription.CreatePending(user.Id, BillingProviderNames.TelegramStars, customer, "price", "monthly");
        await second.GetRequiredService<IBillingSubscriptionWriteRepository>().AddAsync(subscription);
        await second.GetRequiredService<IBillingPaymentWriteRepository>().AddAsync(BillingPayment.CreateWithFinancials(user.Id,
            subscription.TypedId, BillingProviderNames.TelegramStars, "late_invoice", customer, externalSubscriptionId: null,
            externalPaymentMethodId: null, "price", "monthly", BillingSubscription.PendingCheckoutStatus, BillingPaymentKinds.Checkout,
            BillingPaymentFinancials.FromFields(500, "XTR"), currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            webhookEventId: null, providerMetadataJson: null));
        await second.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        var approval = new TelegramStarsUpdateModel(10, 123, "pre_checkout", "late_invoice", "XTR", 500);
        Assert.True(ResultAssert.Success(await handler.Handle(new ProcessTelegramStarsUpdateCommand(approval), CancellationToken.None)).CheckoutApproved);
        TelegramStarsUpdateModel replay = JsonSerializer.Deserialize<TelegramStarsUpdateModel>(held.ParsedEventJson!)!;
        ResultAssert.Success(await handler.Handle(new ProcessTelegramStarsUpdateCommand(replay), CancellationToken.None));
        ResultAssert.Success(await handler.Handle(command, CancellationToken.None));
        BillingWebhookEvent resolved = await fresh.BillingWebhookEvents.AsNoTracking().SingleAsync();
        Assert.Equal(held.Id, resolved.Id);
        Assert.Null(resolved.ParsedEventJson);
        Assert.Equal(2, await fresh.BillingPayments.CountAsync());

        var refund = new TelegramStarsUpdateModel(30, 123, "refund", "late_invoice", "XTR", 500,
            refundBeforeRenewal ? "renewal" : "first_charge", PaymentOccurredAtUtc: now);
        ResultAssert.Success(await handler.Handle(new ProcessTelegramStarsUpdateCommand(refund), CancellationToken.None));
        await using FoodDiaryDbContext restart = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);
        await using ServiceProvider recovery = CreateProvider(restart, includeUsers: true);
        IStarsRefundRecoveryReadRepository pending = recovery.GetRequiredService<IStarsRefundRecoveryReadRepository>();
        const string marker = """{"starsRefundCancellationPending":true}""";
        User deleted = await restart.Users.SingleAsync();
        deleted.MarkDeleted(now.AddDays(-60));
        await restart.SaveChangesAsync();
        IUserCleanupService cleanup = recovery.GetRequiredService<IUserCleanupService>();
        if (refundBeforeRenewal) {
            Assert.Empty(await pending.GetPendingStarsRefundsAsync(marker, 3, CancellationToken.None));
            UserCleanupBatch waiting = await cleanup.CleanupDeletedUsersAsync(now.AddDays(-30), 10, reassignUserId: null);
            Assert.Equal(1, waiting.SkippedCount);
            Assert.Equal(0, waiting.FailedCount);
            TelegramStarsUpdateModel renewal = payment with {
                UpdateId = 25,
                PaymentChargeId = "renewal",
                IsFirstRecurring = false,
                SubscriptionExpirationUtc = now.AddDays(60),
            };
            ResultAssert.Success(await CreateStarsHandler(recovery).Handle(new ProcessTelegramStarsUpdateCommand(renewal), CancellationToken.None));
        }
        Assert.Equal(user.Id, Assert.Single(await pending.GetPendingStarsRefundsAsync(marker, 3, CancellationToken.None)));
        UserCleanupBatch deferred = await cleanup.CleanupDeletedUsersAsync(now.AddDays(-30), 10, reassignUserId: null);
        Assert.Equal(0, deferred.RemovedCount);
        Assert.Equal(1, deferred.SkippedCount);
        Assert.Equal(0, deferred.FailedCount);
        Assert.True(await restart.BillingSubscriptions.AnyAsync());

        IBillingProviderGateway gateway = Substitute.For<IBillingProviderGateway>();
        IBillingProviderGatewayAccessor gateways = Substitute.For<IBillingProviderGatewayAccessor>();
        gateways.GetProviderOrDefault(BillingProviderNames.TelegramStars).Returns(gateway);
        gateway.CancelSubscriptionAsync(Arg.Any<BillingCancellationRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(new BillingCancellationSnapshotModel("canceled", now, now.AddDays(30), CancelAtPeriodEnd: true, now, now, now)));
        IBillingCheckoutLock checkout = Substitute.For<IBillingCheckoutLock>();
        checkout.AcquireAsync(user.Id.Value, Arg.Any<CancellationToken>()).Returns(Substitute.For<IAsyncDisposable>());
        IBillingSubscriptionWriteRepository subscriptions = recovery.GetRequiredService<IBillingSubscriptionWriteRepository>();
        var recover = new RecoverStarsRefundCancellationCommandHandler(subscriptions, recovery.GetRequiredService<IBillingPaymentReadRepository>(), gateways, checkout,
            recovery.GetRequiredService<IBillingTransactionRunner>(), new BillingAccessService(Substitute.For<ISender>(), subscriptions, TimeProvider.System),
            new BillingCancellationRecorder(recovery.GetRequiredService<IBillingCancellationRepository>(), TimeProvider.System), TimeProvider.System);
        ResultAssert.Success(await recover.Handle(new RecoverStarsRefundCancellationCommand(user.Id), CancellationToken.None));
        await gateway.Received(1).CancelSubscriptionAsync(Arg.Is<BillingCancellationRequestModel>(model =>
            model.ExternalPaymentMethodId == "first_charge"), Arg.Any<CancellationToken>());

        await using FoodDiaryDbContext purge = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);
        await using ServiceProvider final = CreateProvider(purge, includeUsers: true);
        UserCleanupBatch completed = await final.GetRequiredService<IUserCleanupService>().CleanupDeletedUsersAsync(now.AddDays(-30), 10, reassignUserId: null);
        Assert.Equal(1, completed.RemovedCount);
        Assert.False(await purge.BillingPayments.AnyAsync());
        ProcessTelegramStarsUpdateCommandHandler afterPurge = CreateStarsHandler(final);
        ResultAssert.Success(await afterPurge.Handle(new ProcessTelegramStarsUpdateCommand(refund), CancellationToken.None));
        ResultAssert.Success(await afterPurge.Handle(command, CancellationToken.None));
        ResultAssert.Failure(await afterPurge.Handle(new ProcessTelegramStarsUpdateCommand(refund with { TotalAmount = 501 }),
            CancellationToken.None), "Billing.WebhookValidationFailed");
        Assert.Equal(refundBeforeRenewal ? 3 : 2, await purge.BillingWebhookEvents.CountAsync());
    }

    [RequiresDockerFact]
    public async Task Stars_ConcurrentDeliveryCommitsOnePaymentAndTimedRole_WithStrictPersistedExpiryAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.CreateTelegram(123, "synthetic");
        Role premium = await context.Roles.FirstOrDefaultAsync(role => role.Name == RoleNames.Premium) ?? Role.Create(RoleNames.Premium);
        if (context.Entry(premium).State == EntityState.Detached) {
            context.Roles.Add(premium);
        }
        context.Users.Add(user);
        await using ServiceProvider first = CreateProvider(context, includeUsers: true);
        string customer = "123:" + user.Id.Value.ToString("N", CultureInfo.InvariantCulture);
        var subscription = BillingSubscription.CreatePending(user.Id, BillingProviderNames.TelegramStars, customer, "stars_30d_500", "monthly");
        await first.GetRequiredService<IBillingSubscriptionWriteRepository>().AddAsync(subscription);
        await first.GetRequiredService<IBillingPaymentWriteRepository>().AddAsync(BillingPayment.CreateWithFinancials(user.Id,
            subscription.TypedId, BillingProviderNames.TelegramStars, "invoice_owned", customer, externalSubscriptionId: null,
            externalPaymentMethodId: null, "stars_30d_500", "monthly", BillingSubscription.PendingCheckoutStatus, BillingPaymentKinds.Checkout,
            BillingPaymentFinancials.FromFields(500, "XTR"), currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            webhookEventId: null, providerMetadataJson: null));
        await first.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        ProcessTelegramStarsUpdateCommandHandler firstHandler = CreateStarsHandler(first);
        var approval = new TelegramStarsUpdateModel(10, 123, "pre_checkout", "invoice_owned", "XTR", 500);
        Result<TelegramStarsUpdateResultModel> approved = await firstHandler.Handle(new ProcessTelegramStarsUpdateCommand(approval), CancellationToken.None);
        ResultAssert.Success(approved);
        Assert.True(approved.Value.CheckoutApproved);
        await using FoodDiaryDbContext secondContext = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);
        await using ServiceProvider second = CreateProvider(secondContext, includeUsers: true);
        DateTime paidAt = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime;
        DateTime ends = paidAt.AddDays(30);
        var payment = new TelegramStarsUpdateModel(20, 123, "payment", "invoice_owned", "XTR", 500, "first_charge",
            ends, paidAt, IsRecurring: true, IsFirstRecurring: true);
        Result<TelegramStarsUpdateResultModel>[] results = await Task.WhenAll(
            firstHandler.Handle(new ProcessTelegramStarsUpdateCommand(payment), CancellationToken.None),
            CreateStarsHandler(second).Handle(new ProcessTelegramStarsUpdateCommand(payment), CancellationToken.None));
        foreach (Result<TelegramStarsUpdateResultModel> result in results) {
            ResultAssert.Success(result);
        }
        await using FoodDiaryDbContext verification = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);
        User saved = await verification.Users.AsNoTracking().SingleAsync(candidate => candidate.Id == user.Id);
        Assert.Multiple(() => {
            Assert.Equal(ends, saved.PremiumAccessEndsAtUtc);
            Assert.Equal(2, verification.BillingPayments.Count());
            Assert.Single(verification.BillingWebhookEvents);
            Assert.Single(verification.UserRoles.Where(role => role.UserId == user.Id));
        });
        IUserSessionPrincipalReader principals = second.GetRequiredService<IUserSessionPrincipalReader>();
        Result<UserSessionPrincipalModel> before = await principals.GetCurrentAsync(user.Id, ends.AddTicks(-10));
        Result<UserSessionPrincipalModel> after = await principals.GetCurrentAsync(user.Id, ends);
        ResultAssert.Success(before);
        ResultAssert.Success(after);
        Assert.Multiple(() => {
            Assert.Contains(RoleNames.Premium, before.Value.Roles, StringComparer.Ordinal);
            Assert.Equal(ends, before.Value.AccessTokenCapUtc);
            Assert.DoesNotContain(RoleNames.Premium, after.Value.Roles, StringComparer.Ordinal);
        });
    }

    [RequiresDockerFact]
    public async Task Stars_StateCursorSurvivesFinancialWritesAndFreshScopesAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.CreateTelegram(123, "synthetic");
        if (!await context.Roles.AnyAsync(role => role.Name == RoleNames.Premium)) {
            context.Roles.Add(Role.Create(RoleNames.Premium));
        }
        context.Users.Add(user);
        await using ServiceProvider first = CreateProvider(context, includeUsers: true);
        string customer = "123:" + user.Id.Value.ToString("N", CultureInfo.InvariantCulture);
        var subscription = BillingSubscription.CreatePending(user.Id, BillingProviderNames.TelegramStars, customer, "price", "monthly");
        await first.GetRequiredService<IBillingSubscriptionWriteRepository>().AddAsync(subscription);
        const string metadata = """{"invoiceUrl":"https://t.me/$original","subscriptionPeriodSeconds":2592000,"extra":7}""";
        await first.GetRequiredService<IBillingPaymentWriteRepository>().AddAsync(BillingPayment.CreateWithFinancials(user.Id,
            subscription.TypedId, BillingProviderNames.TelegramStars, "invoice", customer, externalSubscriptionId: null,
            externalPaymentMethodId: null, "price", "monthly", BillingSubscription.PendingCheckoutStatus, BillingPaymentKinds.Checkout,
            BillingPaymentFinancials.FromFields(500, "XTR"), currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            webhookEventId: null, providerMetadataJson: metadata));
        await first.GetRequiredService<IUnitOfWork>().SaveChangesAsync();

        DateTime paid = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime;
        var initial = new TelegramStarsUpdateModel(20, 123, "payment", "invoice", "XTR", 500, "first",
            paid.AddDays(30), paid, IsRecurring: true, IsFirstRecurring: true);
        TelegramStarsUpdateModel[] updates = [
            new(10, 123, "pre_checkout", "invoice", "XTR", 500),
            initial with { UpdateId = 30, PaymentChargeId = "renewal_1", IsFirstRecurring = false, SubscriptionExpirationUtc = paid.AddDays(45) },
            new(40, 123, "subscription", "invoice", SubscriptionState: "canceled"),
            initial with { UpdateId = 31, PaymentChargeId = "renewal", IsFirstRecurring = false, SubscriptionExpirationUtc = paid.AddDays(60) },
            initial,
            new(39, 123, "subscription", "invoice", SubscriptionState: "active"),
        ];
        foreach (TelegramStarsUpdateModel update in updates) {
            await using FoodDiaryDbContext scope = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);
            await using ServiceProvider provider = CreateProvider(scope, includeUsers: true);
            ResultAssert.Success(await CreateStarsHandler(provider).Handle(new ProcessTelegramStarsUpdateCommand(update), CancellationToken.None));
        }
        BillingSubscription saved = await context.BillingSubscriptions.AsNoTracking().SingleAsync();
        BillingPayment invoice = await context.BillingPayments.AsNoTracking().SingleAsync(payment => payment.ExternalPaymentId == "invoice");
        using var envelope = JsonDocument.Parse(invoice.ProviderMetadataJson!);
        Assert.Multiple(() => {
            Assert.True(saved.CancelAtPeriodEnd);
            Assert.Equal("first", saved.ExternalPaymentMethodId);
            Assert.Equal(paid.AddDays(60), saved.CurrentPeriodEndUtc);
            Assert.Equal("https://t.me/$original", envelope.RootElement.GetProperty("invoiceUrl").GetString());
            Assert.Equal(7, envelope.RootElement.GetProperty("extra").GetInt32());
            Assert.Equal(40, envelope.RootElement.GetProperty("subscriptionState").GetProperty("UpdateId").GetInt64());
        });
    }

    private static ISender CreateBillingProfiles(ServiceProvider provider) {
        ISender sender = Substitute.For<ISender>();
        IUserBillingProfileReadModelRepository profiles = provider.GetRequiredService<IUserBillingProfileReadModelRepository>();
        IUserRoleMembershipService roles = provider.GetRequiredService<IUserRoleMembershipService>();
        sender.Send(Arg.Any<ReserveBillingAccountCommand>(), Arg.Any<CancellationToken>())
            .Returns(call => provider.GetRequiredService<IRequestHandler<ReserveBillingAccountCommand, UserBillingProfileModel?>>()
                .Handle(call.Arg<ReserveBillingAccountCommand>(), call.Arg<CancellationToken>()));
        sender.Send(Arg.Any<GetUserBillingProfileIncludingDeletedQuery>(), Arg.Any<CancellationToken>())
            .Returns(call => profiles.GetBillingProfileIncludingDeletedAsync(call.Arg<GetUserBillingProfileIncludingDeletedQuery>().UserId, call.Arg<CancellationToken>()));
        sender.Send(Arg.Any<EnsureUserPremiumRoleCommand>(), Arg.Any<CancellationToken>()).Returns(async call => {
            EnsureUserPremiumRoleCommand command = call.Arg<EnsureUserPremiumRoleCommand>();
            await roles.SetPremiumAccessEndAsync(command.UserId, command.AccessEndsAtUtc, call.Arg<CancellationToken>());
            await roles.EnsureRoleAsync(command.UserId, RoleNames.Premium, call.Arg<CancellationToken>());
            return Unit.Value;
        });
        sender.Send(Arg.Any<RemoveUserPremiumRoleCommand>(), Arg.Any<CancellationToken>()).Returns(async call => {
            await roles.RemoveRoleAsync(call.Arg<RemoveUserPremiumRoleCommand>().UserId, RoleNames.Premium, call.Arg<CancellationToken>());
            return Unit.Value;
        });
        return sender;
    }

    private static ProcessTelegramStarsUpdateCommandHandler CreateStarsHandler(ServiceProvider provider, TimeProvider? clock = null) {
        clock ??= TimeProvider.System;
        ISender sender = CreateBillingProfiles(provider);
        IBillingPublicConfigProvider config = Substitute.For<IBillingPublicConfigProvider>();
        config.GetPublicConfig().Returns(new BillingPublicConfigModel(BillingProviderNames.Paddle, PaddleClientToken: null,
            [BillingProviderNames.TelegramStars], TelegramStarsPrice: 500));
        IBillingSubscriptionWriteRepository subscriptions = provider.GetRequiredService<IBillingSubscriptionWriteRepository>();
        return new ProcessTelegramStarsUpdateCommandHandler(provider.GetRequiredService<IBillingPaymentWriteRepository>(), subscriptions,
            provider.GetRequiredService<IBillingWebhookEventWriteRepository>(), provider.GetRequiredService<IBillingTransactionRunner>(),
            sender, new BillingAccessService(sender, subscriptions, clock), config,
            new BillingCancellationRecorder(provider.GetRequiredService<IBillingCancellationRepository>(), clock), clock);
    }
}
