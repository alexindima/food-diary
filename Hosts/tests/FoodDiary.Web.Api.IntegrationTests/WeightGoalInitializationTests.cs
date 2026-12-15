using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Enums;
using FoodDiary.Modules.Users.Presentation.Requests;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class WeightGoalInitializationTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task WeightAndTargetInEitherOrder_StartExactlyOneGoalAsync(bool targetFirst) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var owner = User.Create($"weight-{Guid.NewGuid():N}@example.com", "hash");
        owner.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true,
            PrivacyNoticeVersions.Current, DateTime.UtcNow);
        db.Users.Add(owner);
        await db.SaveChangesAsync();

        using HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, owner.Id.Value.ToString());
        const string route = "/api/v1/users/desired-weight";
        if (targetFirst) {
            await SetTargetAsync();
            Assert.False(await db.WeightGoals.AnyAsync(goal => goal.UserId == owner.Id));
            await SetWeightAsync(76);
        } else {
            await SetWeightAsync(76);
            await SetTargetAsync();
        }

        JsonElement initial = await client.GetFromJsonAsync<JsonElement>(route);
        Assert.Equal(76, initial.GetProperty("startWeightKg").GetDouble());
        DateTime startedAt = initial.GetProperty("startedAtUtc").GetDateTime();
        await SetWeightAsync(73);
        await SetTargetAsync();

        WeightGoal stored = await db.WeightGoals.AsNoTracking().SingleAsync(goal => goal.UserId == owner.Id);
        Assert.Multiple(
            () => Assert.Equal(WeightGoalStatus.Active, stored.Status),
            () => Assert.Equal(76, stored.StartWeightKg),
            () => Assert.Equal(68, stored.TargetWeightKg),
            () => Assert.Equal(startedAt, stored.StartedAtUtc));

        async Task SetWeightAsync(double weightKg) {
            using HttpResponseMessage response = await client.PatchAsJsonAsync("/api/v1/users/info", new { weightKg });
            response.EnsureSuccessStatusCode();
        }

        async Task SetTargetAsync() {
            using HttpResponseMessage response = await client.PutAsJsonAsync(route, new UpdateDesiredWeightHttpRequest(68));
            response.EnsureSuccessStatusCode();
        }
    }
}
