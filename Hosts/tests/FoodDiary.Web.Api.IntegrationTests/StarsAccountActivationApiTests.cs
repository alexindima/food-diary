using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class StarsAccountActivationApiTests(ApiWebApplicationFactory factory) : IClassFixture<ApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    [WriteGuarantee("FoodDiary.Modules.Identity.Application.Authentication.Commands.RestoreAccount.RestoreAccountCommand")]
    [WriteGuarantee("FoodDiary.Modules.Users.Contracts.Commands.UpdateUserByAdministrator.UpdateUserByAdministratorCommand")]
    [WriteGuarantee("FoodDiary.Modules.Admin.Application.Commands.UpdateAdminUser.UpdateAdminUserCommand")]
    public async Task ActivationAfterStarsPayment_FirstSessionUsesPaidRoleUntilExpiryAsync(bool deleted) {
        using HttpClient browser = CookieAuthenticationScenario.CreateBrowser(factory);
        CookieIdentity account = await CookieAuthenticationScenario.RegisterAsync(factory, browser);
        using HttpClient admin = CookieAuthenticationScenario.CreateBrowser(factory);
        string path = $"/api/v1/admin/users/{account.Id}";
        if (deleted) {
            using HttpResponseMessage delete = await browser.DeleteAsync("/api/v1/users");
            delete.EnsureSuccessStatusCode();
        } else {
            await CookieAuthenticationScenario.CreateAdministratorAsync(factory, admin);
            using HttpResponseMessage deactivate = await admin.PatchAsJsonAsync(path, new { isActive = false });
            deactivate.EnsureSuccessStatusCode();
        }

        var id = new UserId(account.Id);
        DateTime now = DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()).UtcDateTime;
        DateTime ends = now.AddDays(30);
        // A payment received while the account is inaccessible records a subscription without granting a role.
        await using (AsyncServiceScope seed = factory.Services.CreateAsyncScope()) {
            FoodDiaryDbContext db = seed.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            var subscription = BillingSubscription.CreatePending(id, "TelegramStars", $"customer-{account.Id}", "stars", "monthly");
            subscription.ApplyProviderSnapshot("TelegramStars", $"invoice-{account.Id}", $"charge-{account.Id}", "stars", "monthly",
                "active", now, ends, cancelAtPeriodEnd: false, canceledAtUtc: null, trialStartUtc: null, trialEndUtc: null, "paid", now);
            db.BillingSubscriptions.Add(subscription);
            await db.SaveChangesAsync();
        }

        if (deleted) {
            using HttpResponseMessage restored = await browser.PostAsJsonAsync("/api/v1/auth/restore",
                new RestoreAccountHttpRequest(account.Email, CookieAuthenticationScenario.Password));
            restored.EnsureSuccessStatusCode();
        } else {
            using HttpResponseMessage activated = await admin.PatchAsJsonAsync(path, new { isActive = true, roles = Array.Empty<string>() });
            activated.EnsureSuccessStatusCode();
            await CookieAuthenticationScenario.LoginAsync(browser, account.Email);
        }
        using HttpResponseMessage session = await browser.PostAsync("/api/v1/auth/session", content: null);
        session.EnsureSuccessStatusCode();
        JsonElement first = await session.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains(first.GetProperty("roles").EnumerateArray(), role => string.Equals(role.GetString(), RoleNames.Premium, StringComparison.Ordinal));

        await using AsyncServiceScope verify = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext context = verify.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        Assert.True((await context.BillingSubscriptions.AsNoTracking().SingleAsync(item => item.UserId == id)).PremiumRoleManagedByBilling);
        IUserSessionPrincipalReader principals = verify.ServiceProvider.GetRequiredService<IUserSessionPrincipalReader>();
        UserSessionPrincipalModel current = (await principals.GetCurrentAsync(id, now)).Value;
        Assert.Equal(ends, current.AccessTokenCapUtc);
        Assert.DoesNotContain(RoleNames.Premium, (await principals.GetCurrentAsync(id, ends)).Value.Roles, StringComparer.Ordinal);
    }
}
