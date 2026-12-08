using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Identity.Contracts.Authentication.Common;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using static FoodDiary.Web.Api.IntegrationTests.RecipePluginOAuthTests;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class AdminMcpStandaloneOAuthTests {
    private const string DiaryFeedbackTool = "find_diary_feedback_candidates";

    [RequiresDockerFact]
    public async Task DiaryFeedbackTool_ListsEligibleAccountsAndInspectsPreviouslyContactedEmail() {
        using HttpClient browser = CreateClient(WebOrigin, cookies: true);
        using HttpClient oauth = CreateClient(AdminOrigin, cookies: false);
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        IUserRoleMembershipService roles = scope.ServiceProvider.GetRequiredService<IUserRoleMembershipService>();
        await roles.EnsureRoleAsync(factory.Operator.Id, RoleNames.Admin);
        await CookieAuthenticationScenario.LoginAsync(browser, factory.Operator.Email!);
        JsonElement grant = await ConnectAsync(browser, oauth, AdminMcpAccess.ReadFeedbackScope, browserNavigation: true,
            AdminMcpAccess.ClientId, Callback, Resource);
        string access = grant.GetProperty("access_token").GetString()!;
        Assert.Equal([DiaryFeedbackTool], await ReadToolNamesAsync(oauth, grant), StringComparer.Ordinal);

        FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        DateTime now = DateTime.UtcNow;
        User best = AddDiaryAccount(now.AddDays(-2));
        User next = AddDiaryAccount(now.AddDays(-3));
        User contacted = AddDiaryAccount(now.AddDays(-1));
        User activeTrial = AddDiaryAccount(now.AddDays(2));
        User recentlyActive = AddDiaryAccount(now.AddDays(-1));
        context.Set<UserActivity>().Add(UserActivity.Create(recentlyActive.Id, now.AddDays(-1)));
        AddDiaryAccount(now.AddDays(-1), confirmed: false);
        await context.SaveChangesAsync();
        await context.Database.ExecuteSqlAsync($"""
            INSERT INTO "DiaryFeedbackReceipts" ("UserId", "QueuedAtUtc") VALUES ({contacted.Id.Value}, {now})
            """, CancellationToken.None);

        using HttpResponseMessage allResponse = await SendMcpAsync(oauth, access, DiaryFeedbackTool, new { }, AdminMcpAccess.ResourcePath);
        JsonElement all = (await ReadMcpResultAsync(allResponse)).GetProperty("structuredContent").GetProperty("users");
        Assert.Equal([best.Id.Value, next.Id.Value], all.EnumerateArray().Select(user => user.GetProperty("userId").GetGuid()));
        using HttpResponseMessage shortlist = await SendMcpAsync(oauth, access, DiaryFeedbackTool, new { limit = 1 }, AdminMcpAccess.ResourcePath);
        JsonElement first = Assert.Single((await ReadMcpResultAsync(shortlist)).GetProperty("structuredContent").GetProperty("users").EnumerateArray());
        Assert.Multiple(
            () => Assert.Equal(best.Id.Value, first.GetProperty("userId").GetGuid()),
            () => Assert.Equal("ru", first.GetProperty("language").GetString()),
            () => Assert.Equal(2, first.GetProperty("diaryEntryCount").GetInt32()),
            () => Assert.Equal(2, first.GetProperty("diaryActiveDayCount").GetInt32()),
            () => Assert.False(first.GetProperty("alreadyRequested").GetBoolean()),
            () => Assert.True(first.GetProperty("expiredTrialWithoutSubscription").GetBoolean()),
            () => Assert.Equal(new Uri(AdminOrigin, $"users/{best.Id.Value:D}").AbsoluteUri, first.GetProperty("adminUserUrl").GetString()));

        JsonElement contact = await InspectAsync(contacted.Email!.ToUpperInvariant());
        JsonElement stillInTrial = await InspectAsync(activeTrial.Email!);
        JsonElement emptyDiary = await InspectAsync(factory.Operator.Email!);
        Assert.Multiple(
            () => Assert.Equal(contacted.Id.Value, contact.GetProperty("userId").GetGuid()),
            () => Assert.True(contact.GetProperty("alreadyRequested").GetBoolean()),
            () => Assert.True(contact.GetProperty("isContactable").GetBoolean()),
            () => Assert.False(stillInTrial.GetProperty("expiredTrialWithoutSubscription").GetBoolean()),
            () => Assert.Equal(0, emptyDiary.GetProperty("diaryEntryCount").GetInt32()),
            () => Assert.Equal(JsonValueKind.Null, emptyDiary.GetProperty("lastDiaryEntryAtUtc").ValueKind));
        await AssertMissingToolResultAsync(oauth, access, DiaryFeedbackTool,
            new { email = "not-a-feedback-recipient@example.test" }, "User was not found.");

        using HttpResponseMessage invalidLimit = await SendMcpAsync(oauth, access, DiaryFeedbackTool, new { limit = 11 }, AdminMcpAccess.ResourcePath);
        Assert.True((await ReadMcpResultAsync(invalidLimit)).GetProperty("isError").GetBoolean());
        SharedPersistenceDbContext outbox = scope.ServiceProvider.GetRequiredService<SharedPersistenceDbContext>();
        Assert.False(await outbox.EmailOutbox.AnyAsync(mail => mail.Purpose == "diary_feedback"));

        User AddDiaryAccount(DateTime trialEnd, bool confirmed = true) {
            var user = User.Create($"mcp-diary-feedback-{Guid.NewGuid():N}@example.test", "hash");
            user.SetEmailConfirmed(confirmed);
            user.SetLanguage("ru");
            user.StartPremiumTrial(trialEnd.AddDays(-7), TimeSpan.FromDays(7));
            context.Users.Add(user);
            context.Entry(user).Property(account => account.CreatedOnUtc).CurrentValue = now.AddDays(-20);
            AddMeal(now.AddDays(-12));
            AddMeal(now.AddDays(-11));
            return user;

            void AddMeal(DateTime addedAt) {
                var meal = Meal.Create(user.Id, addedAt);
                context.Meals.Add(meal);
                context.Entry(meal).Property(entry => entry.CreatedOnUtc).CurrentValue = addedAt;
            }
        }

        async Task<JsonElement> InspectAsync(string email) {
            using HttpResponseMessage response = await SendMcpAsync(oauth, access, DiaryFeedbackTool, new { email }, AdminMcpAccess.ResourcePath);
            return Assert.Single((await ReadMcpResultAsync(response)).GetProperty("structuredContent").GetProperty("users").EnumerateArray());
        }
    }
}
