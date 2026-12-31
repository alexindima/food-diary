using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedBillingContextIntegrationTests {
    [RequiresDockerTheory]
    [InlineData("customer", "price", "monthly", "pending_checkout", "txn_current")]
    [InlineData("old-customer", "price", "monthly", "pending_checkout", null)]
    [InlineData("customer", "old-price", "monthly", "pending_checkout", null)]
    [InlineData("customer", "price", "yearly", "pending_checkout", null)]
    [InlineData("customer", "price", "monthly", "completed", null)]
    public async Task Overview_ExposesOnlyMatchingPendingPaddleTransactionAsync(string customer, string price,
        string plan, string status, string? expected) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("recover-paddle@example.test", "hash");
        var sub = BillingSubscription.CreatePending(user.Id, BillingProviderNames.Paddle, "customer", "price", "monthly");
        var payment = BillingPayment.Create(user.Id, sub.Id, sub.Provider, "txn_current", customer,
            externalSubscriptionId: null, externalPaymentMethodId: null, price, plan, status, BillingPaymentKinds.Checkout,
            amount: null, currency: null, currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            webhookEventId: null, providerMetadataJson: null);
        context.Users.Add(user);
        context.BillingSubscriptions.Add(sub);
        context.BillingPayments.Add(payment);
        await context.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(context);
        IBillingSubscriptionReadModelRepository repository = provider.GetRequiredService<IBillingSubscriptionReadModelRepository>();
        BillingSubscriptionOverviewReadModel? overview = await repository.GetOverviewReadModelByUserIdAsync(user.Id);
        Assert.NotNull(overview);
        Assert.Equal(expected, overview.PendingPaddleTransactionId);
    }
}
