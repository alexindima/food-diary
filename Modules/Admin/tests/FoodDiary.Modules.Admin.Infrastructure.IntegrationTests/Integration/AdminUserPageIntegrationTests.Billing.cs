using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Modules.Admin.Infrastructure.IntegrationTests.Integration;

public sealed partial class AdminUserPageIntegrationTests {
    [RequiresDockerFact]
    public async Task ExpiredTrial_UsesBillingPolicyAndCurrentBillingRolesBeforeCountingAndPaging() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        Role premium = await seed.Roles.SingleAsync(role => role.Name == RoleNames.Premium);
        DateTime future = Now.AddSeconds(1);
        (string Provider, string Status, DateTime? End)[] cases = [
            (BillingProviderNames.Stripe, "active", Now.AddDays(-1)),
            (BillingProviderNames.YooKassa, "ACTIVE", null),
            (BillingProviderNames.Paddle, " trialing ", future),
            (BillingProviderNames.Paddle, "trialing", Now),
            (BillingProviderNames.Stripe, "PAST_DUE", future),
            (BillingProviderNames.Stripe, "past_due", null),
            (BillingProviderNames.TelegramStars, "Active", future),
            (BillingProviderNames.TelegramStars, "active", Now),
            (BillingProviderNames.TelegramStars, "active", null),
            (BillingProviderNames.Paddle, "canceled", future),
            (BillingProviderNames.YooKassa, "unknown", future),
        ];
        var expected = new List<UserId>();
        foreach ((string providerName, string status, DateTime? end) in cases) {
            User user = AddAccount(seed, $"policy-{Guid.NewGuid():N}", Now);
            AddSubscription(seed, user, providerName, status, end);
            if (!BillingPremiumAccessPolicy.GrantsPremiumAccess(status, end, Now, providerName)) {
                expected.Add(user.Id);
            }
        }

        User managed = AddAccount(seed, "managed", Now);
        managed.ReplaceRoles([premium]);
        AddSubscription(seed, managed, BillingProviderNames.Stripe, "canceled", Now, managesRole: true);
        User expiredRole = AddAccount(seed, "expired-role", Now);
        expiredRole.ReplaceRoles([premium]);
        expiredRole.SetPremiumAccessEnd(Now);
        AddSubscription(seed, expiredRole, BillingProviderNames.Stripe, "canceled", Now, managesRole: true);
        User manual = AddAccount(seed, "manual", Now);
        manual.ReplaceRoles([premium]);
        AddSubscription(seed, manual, BillingProviderNames.Stripe, "canceled", Now);
        User missingRole = AddAccount(seed, "missing-role", Now);
        AddSubscription(seed, missingRole, BillingProviderNames.Stripe, "canceled", Now, managesRole: true);
        expected.AddRange([expiredRole.Id, manual.Id, missingRole.Id]);
        await seed.SaveChangesAsync();

        await using ServiceProvider provider = CreateProvider(seed);
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IAdminUserPageReader pages = scope.ServiceProvider.GetRequiredService<IAdminUserPageReader>();
        IAdminUserDiaryActivityReader diary = scope.ServiceProvider.GetRequiredService<IAdminUserDiaryActivityReader>();
        var request = new AdminUserPageRequest(Search: null, Page: 1, Limit: 5, UserAccountStatusFilter.Active,
            new UserAdministrationFilter(), Now, Feedback: null, ExpiredTrialWithoutSubscriptionOnly: true);
        AdminUserPage first = await pages.GetPageAsync(request, CancellationToken.None);
        AdminUserPage second = await pages.GetPageAsync(request with { Page = 2 }, CancellationToken.None);
        AdminUserPage pastEnd = await pages.GetPageAsync(request with { Page = int.MaxValue }, CancellationToken.None);

        UserId[] ordered = [.. expected.OrderBy(id => id.Value)];
        Assert.Equal(expected.Count, first.TotalItems);
        Assert.Equal(expected.Count, second.TotalItems);
        Assert.Equal(ordered.Take(5).Select(id => id.Value), first.Items.Select(item => item.Id));
        Assert.Equal(ordered.Skip(5).Select(id => id.Value), second.Items.Select(item => item.Id));
        Assert.Equal(ordered.Take(5), first.PremiumAccess.Keys.OrderBy(id => id.Value));
        Assert.Equal(ordered.Skip(5), second.PremiumAccess.Keys.OrderBy(id => id.Value));
        Assert.Equal(expected.Count, pastEnd.TotalItems);
        Assert.Empty(pastEnd.Items);
        Assert.Empty(pastEnd.PremiumAccess);

        IReadOnlyList<AdminDiaryFeedbackAccount> candidates = await diary.GetFeedbackCandidatesAsync(Criteria, limit: 10, CancellationToken.None);
        Assert.Equal(ordered, candidates.Select(account => account.UserId));
        var filter = new UserAdministrationFilter(Role: RoleNames.Premium, IncludedUserIds: [managed.Id, manual.Id, missingRole.Id]);
        AdminUserPage restricted = await pages.GetPageAsync(request with { Filter = filter }, CancellationToken.None);
        Assert.Equal(1, restricted.TotalItems);
        Assert.Equal(manual.Id.Value, Assert.Single(restricted.Items).Id);
        Assert.False(restricted.PremiumAccess[manual.Id].SubscriptionManagesRole);
        Assert.False((await diary.FindFeedbackAccountAsync(managed.Email!, Now, CancellationToken.None))!.ExpiredTrialWithoutSubscription);
        Assert.True((await diary.FindFeedbackAccountAsync(expiredRole.Email!, Now, CancellationToken.None))!.ExpiredTrialWithoutSubscription);
        Assert.Empty(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>().ChangeTracker.Entries());
    }

    private static void AddSubscription(
        FoodDiaryDbContext context, User user, string provider, string status, DateTime? periodEnd, bool managesRole = false) {
        string key = user.Id.Value.ToString("N");
        var subscription = BillingSubscription.CreatePending(user.Id, provider, $"ctm_{key}", "price", "monthly");
        subscription.ApplyProviderSnapshot(provider, $"sub_{key}", externalPaymentMethodId: null, "price", "monthly", status,
            Now.AddDays(-14), periodEnd, cancelAtPeriodEnd: false, canceledAtUtc: null, trialStartUtc: null, trialEndUtc: null,
            $"event_{key}", Now);
        subscription.MarkPremiumRoleManagedByBilling(managesRole, Now);
        context.BillingSubscriptions.Add(subscription);
        // Historical provider values can include whitespace even though current writes trim it.
        context.Entry(subscription).Property(item => item.Status).CurrentValue = status;
    }
}
