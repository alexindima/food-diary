using System.Net;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class ProfileCalendarEvaluationTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Users.Application.Commands.UpdateUser.UpdateUserCommand")]
    public async Task SavedCalendarChange_QueuesOneEvaluationPerEffectiveChangeAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"calendar-{Guid.NewGuid():N}@example.com", "hash");
        user.SetTimeZone("UTC");
        db.Users.Add(user);
        await db.SaveChangesAsync();
        using HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
        foreach ((string zone, long revision) in new[] { ("Asia/Tbilisi", 1L), ("Asia/Tbilisi", 1L), ("UTC", 2L) }) {
            using HttpResponseMessage update = await client.PatchAsJsonAsync("/api/v1/users/info", new { timeZoneId = zone });
            Assert.Equal(HttpStatusCode.OK, update.StatusCode);
            Assert.Equal(zone, await SavedZoneAsync(db, user.Id));
            long? requested = await db.AchievementEvaluationOutbox.Where(m => m.UserId == user.Id)
                .Select(m => (long?)m.Revision).SingleOrDefaultAsync();
            Assert.True(requested is not null, "A saved calendar change must enqueue achievement evaluation");
            Assert.Equal(revision, requested.Value);
        }
    }

    [RequiresDockerFact]
    public async Task CalendarChange_FailureAfterEnqueue_RollsBackProfileAndEvaluationAsync() {
        bool enqueued = false;
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services => {
            ServiceDescriptor original = services.Single(d => d.ServiceType == typeof(IUserCalendarAchievementEvaluationRequest));
            services.AddScoped<IUserCalendarAchievementEvaluationRequest>(provider =>
                new FailAfterEnqueue((IUserCalendarAchievementEvaluationRequest)original.ImplementationFactory!(provider),
                    () => enqueued = true));
        }));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"rollback-{Guid.NewGuid():N}@example.com", "hash");
        user.SetTimeZone("UTC");
        db.Users.Add(user);
        await db.SaveChangesAsync();
        using HttpClient client = host.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());

        using HttpResponseMessage update = await client.PatchAsJsonAsync("/api/v1/users/info", new { timeZoneId = "Asia/Tbilisi" });

        Assert.True(enqueued);
        Assert.Equal(HttpStatusCode.InternalServerError, update.StatusCode);
        Assert.Equal("UTC", await SavedZoneAsync(db, user.Id));
        Assert.False(await db.AchievementEvaluationOutbox.AnyAsync(m => m.UserId == user.Id));
    }

    private static Task<string?> SavedZoneAsync(FoodDiaryDbContext db, UserId userId) =>
        db.Users.AsNoTracking().Where(u => u.Id == userId).Select(u => u.Preferences.TimeZoneId).SingleAsync();

    [ExcludeFromCodeCoverage]
    private sealed class FailAfterEnqueue(IUserCalendarAchievementEvaluationRequest inner, Action onEnqueued)
        : IUserCalendarAchievementEvaluationRequest {
        public async Task EnqueueAsync(UserId userId, CancellationToken cancellationToken = default) {
            await inner.EnqueueAsync(userId, cancellationToken);
            onEnqueued();
            throw new InvalidOperationException("Simulated failure after calendar evaluation was queued.");
        }
    }
}
