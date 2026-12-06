using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Ai.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.ReadModel.Composition.Admin;

namespace FoodDiary.Modules.Admin.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class AdminDashboardMetricsIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task Metrics_KeepCurrenciesSeparateDeduplicatePayersAndRespectExclusiveEnd() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        DateTime start = new(2031, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var user = User.Create($"dashboard-{Guid.NewGuid():N}@example.com", "hash");
        var systemOwner = User.CreateSystemContentOwner();
        context.Users.AddRange(user, systemOwner);
        context.Entry(user).Property(item => item.CreatedOnUtc).CurrentValue = start;
        context.Entry(systemOwner).Property(item => item.CreatedOnUtc).CurrentValue = start;
        context.BillingPayments.AddRange(Payment(user.Id, start, "USD", 10), Payment(user.Id, start.AddDays(1), "EUR", 20),
            Payment(user.Id, start.AddDays(3), "USD", 999), Payment(user.Id, start, "USD", 100, "failed"));
        var usage = AiUsage.Create(user.Id, "test", "test", 100, 50, 150);
        context.AiUsages.Add(usage);
        context.Entry(usage).Property(item => item.CreatedOnUtc).CurrentValue = start;
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var reader = new AdminDashboardMetricsReader(context);
        AdminDashboardMetrics result = await reader.GetAsync(start, start.AddDays(3), monthly: false, CancellationToken.None);
        Assert.Equal(1, result.Registrations);
        Assert.Equal(1, result.PayingUsers);
        Assert.Equal(150, result.AiTokens);
        Assert.Equal(3, result.Trend.Count);
        Assert.Equal(new AdminDashboardRevenuePoint("USD", 10), Assert.Single(result.Trend[0].Revenue));
        Assert.Equal(new AdminDashboardRevenuePoint("EUR", 20), Assert.Single(result.Trend[1].Revenue));
        Assert.Empty(result.Trend[2].Revenue);
        Assert.Empty(context.ChangeTracker.Entries());
        AdminDashboardMetrics monthly = await reader.GetAsync(start, start.AddDays(3), monthly: true, CancellationToken.None);
        Assert.Equal(2, Assert.Single(monthly.Trend).Revenue.Count);
    }

    [RequiresDockerFact]
    public async Task Registrations_ExcludeProvisionedQaAccountsWithinTheHalfOpenRange() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        DateTime start = new(2031, 2, 1, 20, 0, 0, DateTimeKind.Utc);
        DateTime end = start.AddDays(1);
        AddRegistration(context, start.AddSeconds(-1));
        User actor = AddRegistration(context, start);
        User softDeleted = AddRegistration(context, end.AddSeconds(-1));
        softDeleted.MarkDeleted(end);
        AddRegistration(context, end);
        User qaUser = AddRegistration(context, start.AddMinutes(1));
        DateTimeOffset reservedAt = new(start);
        var qaAccount = AdminMcpQaAccount.Reserve(slot: 1, actor.Id, reservedAt);
        qaAccount.Apply(qaUser.Id, reservedAt.AddMinutes(1));
        context.Add(qaAccount);
        context.Add(AdminMcpQaAccount.Reserve(slot: 2, actor.Id, reservedAt));
        var systemOwner = User.CreateSystemContentOwner();
        context.Users.Add(systemOwner);
        context.Entry(systemOwner).Property(item => item.CreatedOnUtc).CurrentValue = start;
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var reader = new AdminDashboardMetricsReader(context);

        int count = await reader.CountRegistrationsAsync(start, end, CancellationToken.None);
        AdminDashboardMetrics dashboard = await reader.GetAsync(start, end, monthly: false, CancellationToken.None);

        Assert.Equal(2, count);
        Assert.Equal(3, dashboard.Registrations);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task RegistrationConversion_CountsRetainedCohortSignalsOncePerUserThroughObservation() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        DateTime start = new(2031, 3, 1, 20, 0, 0, DateTimeKind.Utc);
        DateTime end = start.AddDays(1);
        DateTime observedAt = end.AddDays(1);
        User payer = AddRegistration(context, start);
        payer.SetEmailConfirmed(isConfirmed: true);
        payer.StartPremiumTrial(start.AddMinutes(1), TimeSpan.FromHours(1));
        User trial = AddRegistration(context, start.AddMinutes(1));
        trial.SetEmailConfirmed(isConfirmed: true);
        trial.StartPremiumTrial(observedAt, TimeSpan.FromDays(1));
        trial.SetManualPremiumGrant(observedAt, "Expired at observation");
        User manual = AddRegistration(context, end.AddSeconds(-1));
        manual.SetManualPremiumGrant(observedAt.AddDays(1), "Support");
        User softDeleted = AddRegistration(context, end.AddMinutes(-1));
        softDeleted.SetManualPremiumGrant(observedAt.AddDays(1), "Historical");
        softDeleted.MarkDeleted(observedAt);

        User qa = AddRegistration(context, start.AddMinutes(1));
        qa.SetEmailConfirmed(isConfirmed: true);
        qa.StartPremiumTrial(start.AddMinutes(1), TimeSpan.FromDays(1));
        var reservation = AdminMcpQaAccount.Reserve(1, payer.Id, new DateTimeOffset(start));
        reservation.Apply(qa.Id, new DateTimeOffset(start.AddMinutes(1)));
        context.Add(reservation);
        User before = AddRegistration(context, start.AddSeconds(-1));
        User after = AddRegistration(context, end);
        var systemOwner = User.CreateSystemContentOwner();
        context.Users.Add(systemOwner);
        context.Entry(systemOwner).Property(item => item.CreatedOnUtc).CurrentValue = start;

        context.BillingPayments.AddRange(
            Payment(payer.Id, end.AddHours(1), "USD", 10),
            Payment(payer.Id, observedAt, "XTR", 20),
            Payment(trial.Id, end, "USD", 0),
            Payment(trial.Id, end, "USD", 15, "failed"),
            Payment(trial.Id, end, "USD", 10, kind: BillingPaymentKinds.Refund),
            Payment(manual.Id, start, "USD", 10),
            Payment(softDeleted.Id, observedAt.AddSeconds(1), "USD", 10),
            Payment(qa.Id, end, "USD", 10),
            Payment(before.Id, end, "USD", 10),
            Payment(after.Id, end, "USD", 10));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        var reader = new AdminDashboardMetricsReader(context);

        AdminRegistrationConversionCounts counts = await reader.GetRegistrationConversionAsync(start, end, observedAt, CancellationToken.None);
        AdminRegistrationConversionCounts partial = await reader.GetRegistrationConversionAsync(
            start, start.AddMinutes(1), observedAt, CancellationToken.None);
        AdminRegistrationConversionCounts empty = await reader.GetRegistrationConversionAsync(
            observedAt.AddDays(1), observedAt.AddDays(2), observedAt.AddDays(2), CancellationToken.None);

        Assert.Equal(new AdminRegistrationConversionCounts(4, 2, 1, 2, 1), counts);
        Assert.Equal(new AdminRegistrationConversionCounts(1, 1, 1, 1, 0), partial);
        Assert.Equal(new AdminRegistrationConversionCounts(0, 0, 0, 0, 0), empty);
        Assert.Empty(context.ChangeTracker.Entries());
    }

    private static User AddRegistration(FoodDiaryDbContext context, DateTime registeredAtUtc) {
        var user = User.Create($"dashboard-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        context.Entry(user).Property(item => item.CreatedOnUtc).CurrentValue = registeredAtUtc;
        return user;
    }

    private static BillingPayment Payment(UserId userId, DateTime occurred, string currency, decimal amount,
        string status = "completed", string kind = BillingPaymentKinds.Transaction) =>
        BillingPayment.Create(userId, billingSubscriptionId: null, provider: "paddle", externalPaymentId: Guid.NewGuid().ToString(),
            externalCustomerId: null, externalSubscriptionId: null, externalPaymentMethodId: null, externalPriceId: null, plan: null,
            status, kind, amount, currency, currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            webhookEventId: null, providerMetadataJson: null, occurredAtUtc: occurred);
}
