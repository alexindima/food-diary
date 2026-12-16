using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Contracts.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedBillingContextIntegrationTests {
    [RequiresDockerFact]
    public async Task RenewalRestart_AfterLostResponse_UsesCommittedWindowAndStopsNewPostsAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        DateTime now = new(2026, 12, 10, 12, 0, 0, DateTimeKind.Utc);
        string connection = context.Database.GetConnectionString()!;
        var user = User.Create("renewal-restart@example.com", "hash");
        context.Users.Add(user);
        var initial = BillingSubscription.CreatePending(user.Id, BillingProviderNames.YooKassa, user.Id.Value.ToString(), "price", "monthly");
        initial.ApplyProviderSnapshot(BillingProviderNames.YooKassa, "previous", "pm_saved", "price", "monthly", "active",
            now.AddMonths(-1), now.AddMinutes(-1), cancelAtPeriodEnd: false, canceledAtUtc: null, trialStartUtc: null,
            trialEndUtc: null, "initial", now.AddMonths(-1));
        context.BillingSubscriptions.Add(initial);
        await context.SaveChangesAsync();

        ISender users = WorkflowUsers(user);
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        gateway.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns<Task<Result<BillingRecurringPaymentModel>>>(async call => {
                // An independent connection must see the attempt while the provider is still processing.
                await using FoodDiaryDbContext verification = databaseFixture.CreateDbContext(connection);
                BillingSubscription saved = await verification.BillingSubscriptions.AsNoTracking().SingleAsync();
                Assert.Multiple(
                    () => Assert.Equal(now, saved.RenewalAttemptStartedAtUtc),
                    () => Assert.Equal(64, saved.RenewalAttemptKey?.Length),
                    () => Assert.Equal(call.Arg<BillingRecurringPaymentRequestModel>().IdempotenceKey, saved.RenewalAttemptKey));
                throw new OperationCanceledException("Worker stopped before recording the payment response.");
            });

        async Task<BillingRenewalRunResult> ProcessAsync(DateTime at, CancellationToken cancellationToken) {
            await using FoodDiaryDbContext fresh = databaseFixture.CreateDbContext(connection);
            TimeProvider clock = Substitute.For<TimeProvider>();
            clock.GetUtcNow().Returns(new DateTimeOffset(at));
            await using ServiceProvider provider = CreateProvider(fresh, clock: clock);
            IBillingSubscriptionWriteRepository subscriptions = provider.GetRequiredService<IBillingSubscriptionWriteRepository>();
            var command = new RenewDueSubscriptionsCommandHandler(subscriptions, provider.GetRequiredService<IBillingPaymentWriteRepository>(),
                users, provider.GetRequiredService<IBillingTransactionRunner>(), [gateway], new BillingAccessService(users, subscriptions, clock), clock);
            return await command.Handle(new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10), cancellationToken);
        }

        await Assert.ThrowsAsync<OperationCanceledException>(() => ProcessAsync(now.AddTicks(7), CancellationToken.None));
        BillingRenewalRunResult restarted = await ProcessAsync(now.AddHours(25), CancellationToken.None);
        BillingRenewalRunResult nextRun = await ProcessAsync(now.AddHours(26), CancellationToken.None);
        BillingSubscription stopped = await context.BillingSubscriptions.AsNoTracking().SingleAsync();
        Assert.Multiple(
            () => Assert.Equal(1, restarted.Failed),
            () => Assert.Equal(0, nextRun.Processed),
            () => Assert.Equal("past_due", stopped.Status),
            () => Assert.Null(stopped.NextBillingAttemptUtc),
            () => Assert.Equal(now, stopped.RenewalAttemptStartedAtUtc));
        await gateway.Received(1).CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
    }
}
