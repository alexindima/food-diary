using FoodDiary.Modules.Billing.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Billing.Infrastructure.Tests;

[ExcludeFromCodeCoverage]
public sealed class BillingOverviewProjectionTests {
    [Fact]
    public void Overview_TranslatesPendingCheckoutAsBoundedOwnerScopedProjection() {
        DbContextOptions<BillingDbContext> options = new DbContextOptionsBuilder<BillingDbContext>()
            .UseNpgsql("Host=localhost;Database=metadata_only;Username=unused")
            .Options;
        using var context = new BillingDbContext(options);
        var repository = new BillingSubscriptionRepository(context.BillingSubscriptions, context.BillingPayments);
        string sql = repository.OverviewForUser(UserId.New()).ToQueryString();
        Assert.Multiple(
            () => Assert.Contains("BillingSubscriptionId", sql, StringComparison.Ordinal),
            () => Assert.Contains("ExternalPaymentId", sql, StringComparison.Ordinal),
            () => Assert.Contains("ORDER BY", sql, StringComparison.Ordinal),
            () => Assert.Contains("LIMIT 1", sql, StringComparison.Ordinal),
            () => Assert.DoesNotContain("ProviderMetadataJson", sql, StringComparison.Ordinal));
    }
}
