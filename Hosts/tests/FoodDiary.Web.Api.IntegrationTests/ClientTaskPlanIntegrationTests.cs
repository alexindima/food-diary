using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Presentation.Responses;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class ClientTaskPlanIntegrationTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task Plan_MatchesActiveTaskFiltersAndExcludesHistoryAfterRevocationAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var owner = User.Create($"owner-{Guid.NewGuid():N}@example.com", "hash");
        var client = User.Create($"client-{Guid.NewGuid():N}@example.com", "hash");
        DateTime now = DateTime.UtcNow;
        client.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, now);
        var invitation = DietologistInvitation.Create(client.Id, owner.Email!, Guid.NewGuid().ToString("N"),
            now.AddDays(1), DietologistPermissions.AllEnabled);
        invitation.Accept(owner.Id);
        ClientTask CreateTask(string title, DateTime? due) =>
            ClientTask.Create(owner.Id, client.Id, title, details: null, due, invitation.Id);

        DateTime from = now.Date.AddDays(4);
        DateTime to = from.AddDays(7);
        ClientTask outside = CreateTask("Completed after this week", to);
        outside.Complete();
        db.AddRange(owner, client, invitation, outside);
        await db.SaveChangesAsync();

        using HttpClient browser = factory.CreateClient();
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, client.Id.Value.ToString());
        const string path = "/api/v1/client-tasks";
        string period = $"fromUtc={from:O}&toUtc={to:O}";
        async Task<ClientTaskPlanHttpResponse> GetPlanAsync(int limit = 12) =>
            (await browser.GetFromJsonAsync<ClientTaskPlanHttpResponse>(FormattableString.Invariant($"{path}/plan?{period}&limit={limit}")))!;
        async Task<ClientTaskHttpResponse[]> GetTasksAsync(string filter) =>
            (await browser.GetFromJsonAsync<ClientTaskHttpResponse[]>($"{path}?archived=false&page=1&{filter}"))!;

        ClientTaskPlanHttpResponse offWeek = await GetPlanAsync();
        Assert.Multiple(
            () => Assert.True(offWeek.HasTasks),
            () => Assert.Null(offWeek.Nearest),
            () => Assert.Empty(offWeek.Scheduled),
            () => Assert.Empty(offWeek.Undated));

        ClientTask first = CreateTask("Before this week", from.AddDays(-1));
        ClientTask completed = CreateTask("At week start", from);
        completed.Complete();
        ClientTask cancelled = CreateTask("Cancelled", from.AddDays(1));
        cancelled.Cancel();
        ClientTask upcoming = CreateTask("Upcoming", from.AddDays(2));
        db.AddRange(first, completed, cancelled, upcoming,
            CreateTask("Undated one", due: null), CreateTask("Undated two", due: null));
        await db.SaveChangesAsync();

        ClientTaskHttpResponse nearest = Assert.Single(await GetTasksAsync("openOnly=true&limit=1"));
        ClientTaskHttpResponse[] scheduled = await GetTasksAsync($"{period}&limit=100");
        ClientTaskHttpResponse[] undated = await GetTasksAsync("undatedOnly=true&limit=12");
        ClientTaskPlanHttpResponse plan = await GetPlanAsync();
        ClientTaskPlanHttpResponse shortPlan = await GetPlanAsync(limit: 1);
        Assert.Multiple(
            () => Assert.Equal(first.Id.Value, nearest.Id),
            () => Assert.Equal(new[] { completed.Id.Value, upcoming.Id.Value }.Order(), scheduled.Select(task => task.Id).Order()),
            () => Assert.Equal(2, undated.Length),
            () => Assert.True(plan.HasTasks),
            () => Assert.Equal(nearest, plan.Nearest),
            () => Assert.Equal(scheduled, plan.Scheduled),
            () => Assert.Equal(undated, plan.Undated),
            () => Assert.Equal(scheduled, shortPlan.Scheduled),
            () => Assert.Equal(undated[0], Assert.Single(shortPlan.Undated)));

        invitation.Revoke();
        await db.SaveChangesAsync();
        ClientTaskPlanHttpResponse archived = await GetPlanAsync();
        Assert.Multiple(
            () => Assert.False(archived.HasTasks),
            () => Assert.Null(archived.Nearest),
            () => Assert.Empty(archived.Scheduled),
            () => Assert.Empty(archived.Undated));
    }
}
