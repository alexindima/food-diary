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
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class WeightGoalInitializationTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [WriteGuarantee("FoodDiary.Modules.Users.Application.Commands.UpdateDesiredWaist.UpdateDesiredWaistCommand")]
    [WriteGuarantee("FoodDiary.Modules.Users.Application.Commands.UpdateDesiredWeight.UpdateDesiredWeightCommand")]
    [WriteGuarantee("FoodDiary.Modules.Users.Application.Commands.UpdateGoals.UpdateGoalsCommand")]
    [WriteGuarantee("FoodDiary.Modules.Users.Contracts.Commands.InitializePendingBodyGoals.InitializePendingBodyGoalsCommand")]
    [InlineData(false, true, false)]
    [InlineData(true, true, false)]
    [InlineData(false, false, false)]
    [InlineData(true, false, false)]
    [InlineData(false, true, true)]
    [InlineData(true, true, true)]
    public async Task FirstMeasurementAndTarget_SerializeOnTheOwnerBeforeReadingStateAsync(
        bool waist, bool targetFirst, bool combinedGoals) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        await using FoodDiaryDbContext db = TransactionWait.CreateWriter(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>());
        var owner = User.Create($"goal-{Guid.NewGuid():N}@example.test", "hash");
        owner.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        db.Users.Add(owner);
        await db.SaveChangesAsync();

        using HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, owner.Id.Value.ToString());
        client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString("N"));
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        CancellationToken token = timeout.Token;
        string metric = waist ? "waist" : "weight";
        object target = waist ? new { desiredWaistCm = 70 } : new { desiredWeightKg = 68 };
        DateTime date = DateTime.UtcNow.Date;
        object measurement = waist ? new { date, circumferenceCm = 84 } : new { date, weightKg = 76 };

        string targetRoute = await EditorRoute.ForCurrentAsync(client, combinedGoals ? "/api/v1/goals" : $"/api/v1/users/desired-{metric}");
        Task<HttpResponseMessage> SetTargetAsync() => combinedGoals
            ? client.PatchAsJsonAsync(targetRoute, target, token)
            : client.PutAsJsonAsync(targetRoute, target, token);

        Task<HttpResponseMessage> MeasureAsync() => client.PostAsJsonAsync($"/api/v1/{metric}-entries", measurement, token);

        // Pin the shared serialization point and verify that each command waits for it, in both orders.
        await using IDbContextTransaction gate = await db.Database.BeginTransactionAsync(token);
        _ = await db.Database.SqlQuery<Guid>($"""
            SELECT "Id" AS "Value" FROM "Users" WHERE "Id" = {owner.Id.Value} FOR NO KEY UPDATE
            """).ToArrayAsync(token);
        Task<HttpResponseMessage> first = targetFirst ? SetTargetAsync() : MeasureAsync();
        bool blocked = await TransactionWait.ObserveAsync(db, first, token);
        Task<HttpResponseMessage> second = targetFirst ? MeasureAsync() : SetTargetAsync();
        await gate.CommitAsync(token);
        using HttpResponseMessage firstResult = await first;
        using HttpResponseMessage secondResult = await second;
        firstResult.EnsureSuccessStatusCode();
        secondResult.EnsureSuccessStatusCode();
        Assert.True(blocked, "The first writer did not acquire the owner lock.");

        if (waist) {
            WaistGoal stored = await db.WaistGoals.AsNoTracking().SingleAsync(goal => goal.UserId == owner.Id, token);
            Assert.Multiple(
                () => Assert.Equal(WaistGoalStatus.Active, stored.Status),
                () => Assert.Equal(84, stored.StartWaistCm),
                () => Assert.Equal(70, stored.TargetWaistCm));
        } else {
            WeightGoal stored = await db.WeightGoals.AsNoTracking().SingleAsync(goal => goal.UserId == owner.Id, token);
            Assert.Multiple(
                () => Assert.Equal(WeightGoalStatus.Active, stored.Status),
                () => Assert.Equal(76, stored.StartWeightKg),
                () => Assert.Equal(68, stored.TargetWeightKg));
        }
    }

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
            using HttpResponseMessage response = await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, route), new UpdateDesiredWeightHttpRequest(68));
            response.EnsureSuccessStatusCode();
        }
    }
}
