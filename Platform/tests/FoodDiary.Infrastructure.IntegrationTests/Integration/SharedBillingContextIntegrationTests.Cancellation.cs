using FoodDiary.Testing.Assertions;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.CancelSubscription;
using FoodDiary.Modules.Billing.Application.Models;
using FoodDiary.Modules.Billing.Application.Queries.GetBillingOverview;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.CheckUserAccess;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedBillingContextIntegrationTests {
    [RequiresDockerFact]
    public async Task Cancellation_ConfirmedAsCallerDisconnects_PersistsOnceBeforeOverviewAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.CreateTelegram(123, "synthetic");
        DateTime now = DateTime.UtcNow;
        DateTime end = now.AddDays(30);
        var subscription = BillingSubscription.CreatePending(user.Id, BillingProviderNames.Paddle, "customer", "price", "monthly");
        subscription.ApplyProviderSnapshot(BillingProviderNames.Paddle, "sub", externalPaymentMethodId: null,
            "price", "monthly", "active", now, end, cancelAtPeriodEnd: false, canceledAtUtc: null,
            trialStartUtc: null, trialEndUtc: null, "active", now, webhookOccurredAtUtc: now);
        context.Users.Add(user);
        context.BillingSubscriptions.Add(subscription);
        await context.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(context);
        using var request = new CancellationTokenSource();
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<CheckUserAccessQuery>(), Arg.Any<CancellationToken>()).Returns((Error?)null);
        sender.Send(Arg.Any<GetUserBillingProfileQuery>(), Arg.Any<CancellationToken>()).Returns(Result.Success(
            new UserBillingProfileModel(user.Id, Email: null, IsActive: true, IsDeleted: false, HasPaidPremium: true,
                PremiumTrialStartedAtUtc: null, PremiumTrialEndsAtUtc: null)));
        sender.Send(Arg.Any<GetBillingOverviewQuery>(), Arg.Any<CancellationToken>()).Returns(call => {
            call.Arg<CancellationToken>().ThrowIfCancellationRequested();
            return Result.Success(new BillingOverviewModel(IsPremium: true, "active", "monthly", BillingProviderNames.Paddle,
                now, end, NextBillingAttemptUtc: null, CancelAtPeriodEnd: true, RenewalEnabled: false,
                ManageBillingAvailable: true, PremiumTrialStartUtc: null, PremiumTrialEndUtc: null, PremiumTrialActive: false,
                PremiumTrialUsed: false, CanStartPremiumTrial: false, BillingProviderNames.Paddle,
                PaddleClientToken: null, [BillingProviderNames.Paddle]));
        });
        IBillingProviderGateway gateway = Substitute.For<IBillingProviderGateway>();
        gateway.CancelSubscriptionAsync(Arg.Any<BillingCancellationRequestModel>(), request.Token).Returns(_ => {
            request.Cancel();
            return Result.Success(new BillingCancellationSnapshotModel("active", now, end, CancelAtPeriodEnd: true,
                CanceledAtUtc: null, end, now.AddSeconds(1)));
        });
        IBillingProviderGatewayAccessor gateways = Substitute.For<IBillingProviderGatewayAccessor>();
        gateways.GetProviderOrDefault(BillingProviderNames.Paddle).Returns(gateway);
        IBillingSubscriptionWriteRepository subscriptions = provider.GetRequiredService<IBillingSubscriptionWriteRepository>();
        var handler = new CancelSubscriptionCommandHandler(sender, subscriptions, provider.GetRequiredService<IBillingPaymentReadRepository>(), gateways,
            provider.GetRequiredService<IBillingCheckoutLock>(), provider.GetRequiredService<IBillingTransactionRunner>(),
            new BillingCancellationRecorder(provider.GetRequiredService<IBillingCancellationRepository>(), TimeProvider.System),
            new BillingAccessService(sender, subscriptions, TimeProvider.System), TimeProvider.System);

        IBillingPublicConfigProvider config = Substitute.For<IBillingPublicConfigProvider>();
        config.GetPublicConfig().Returns(new BillingPublicConfigModel(BillingProviderNames.Paddle, PaddleClientToken: null, [BillingProviderNames.Paddle]));
        var overviewHandler = new GetBillingOverviewQueryHandler(sender, provider.GetRequiredService<IBillingSubscriptionReadModelRepository>(),
            new BillingCheckoutAvailability(config, provider.GetRequiredService<IBillingWebhookEventReadRepository>(),
                provider.GetRequiredService<IStarsRefundRecoveryReadRepository>(), provider.GetRequiredService<IBillingSettlementReadRepository>()),
            TimeProvider.System);
        BillingOverviewModel observed = ResultAssert.Success(await overviewHandler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None));
        Assert.NotNull(observed.AgreementVersion);
        var command = new CancelSubscriptionCommand(user.Id.Value, observed.AgreementVersion);
        BillingCancellationModel canceled = ResultAssert.Success(await handler.Handle(command, request.Token));
        BillingCancellationModel replay = ResultAssert.Success(await handler.Handle(command, CancellationToken.None));

        await using FoodDiaryDbContext verification = databaseFixture.CreateDbContext(context.Database.GetConnectionString()!);
        BillingSubscription saved = await verification.BillingSubscriptions.AsNoTracking().SingleAsync(CancellationToken.None);
        BillingCancellation history = await verification.BillingCancellations.AsNoTracking().SingleAsync(CancellationToken.None);
        Assert.Multiple(() => {
            Assert.True(request.IsCancellationRequested);
            Assert.True(saved.CancelAtPeriodEnd);
            Assert.Equal(history.Id, canceled.CancellationId);
            Assert.Equal(history.Id, replay.CancellationId);
            Assert.Equal("scheduled", history.Outcome);
            Assert.Equal(user.Id, history.UserId);
        });
        await gateway.Received(1).CancelSubscriptionAsync(Arg.Any<BillingCancellationRequestModel>(), Arg.Any<CancellationToken>());
    }
}
