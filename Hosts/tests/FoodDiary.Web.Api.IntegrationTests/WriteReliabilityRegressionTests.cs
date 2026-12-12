using System.Net;
using System.Text.Json;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Exercises.Presentation.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class WriteReliabilityRegressionTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    [RequiresDockerFact]
    [WriteGuarantee("CreateExerciseEntryCommand")]
    public async Task CreateExercise_AfterLostCacheCompletion_ReplaysOriginalEntryAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> isolated = WithCache(cache);
        using HttpClient client = isolated.CreateClient();
        string email = await RegisterAsync(client);
        var body = new CreateExerciseEntryHttpRequest(DateTime.UtcNow.Date, "Running", 30, 100, Name: null, Notes: null);
        string key = Guid.NewGuid().ToString("D");

        cache.LoseNextCompletion();
        using HttpResponseMessage first = await SendExerciseAsync(client, body, key);
        Assert.Equal(HttpStatusCode.Conflict, first.StatusCode);
        Assert.Equal("Idempotency.LeaseLost", (await first.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Guid originalId = Assert.Single(await GetExerciseIdsAsync(isolated, email));

        using HttpResponseMessage replay = await SendExerciseAsync(client, body, key);
        Guid replayId = await GetCreatedIdAsync(replay);
        Guid[] after = await GetExerciseIdsAsync(isolated, email);
        Assert.Multiple(
            () => Assert.Single(after),
            () => Assert.Equal(originalId, replayId));
    }

    [RequiresDockerFact]
    [WriteGuarantee("CreateExerciseEntryCommand")]
    public async Task CreateExercise_ReusedKeyWithDifferentPayload_ReturnsConflictAsync() {
        await using WebApplicationFactory<Program> isolated = WithCache(new LosingCompletionStore());
        using HttpClient client = isolated.CreateClient();
        string email = await RegisterAsync(client);
        var body = new CreateExerciseEntryHttpRequest(DateTime.UtcNow.Date, "Running", 30, 100, Name: null, Notes: null);
        string key = Guid.NewGuid().ToString("D");
        using HttpResponseMessage first = await SendExerciseAsync(client, body, key);
        Guid originalId = await GetCreatedIdAsync(first);

        using HttpResponseMessage conflict = await SendExerciseAsync(client, body with { DurationMinutes = 40 }, key);
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        Assert.Equal("Idempotency.Conflict", (await conflict.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Assert.Equal(originalId, Assert.Single(await GetExerciseIdsAsync(isolated, email)));
    }

    [RequiresDockerFact]
    [WriteGuarantee("CreateExerciseEntryCommand")]
    public async Task CreateExercise_ConcurrentRetries_CommitOneEntryAsync() {
        var cache = new LosingCompletionStore();
        await using WebApplicationFactory<Program> isolated = WithCache(cache);
        using HttpClient client = isolated.CreateClient();
        string email = await RegisterAsync(client);
        var body = new CreateExerciseEntryHttpRequest(DateTime.UtcNow.Date, "Running", 30, 100, Name: null, Notes: null);
        string key = Guid.NewGuid().ToString("D");

        async Task<Guid> CreateAsync() {
            using HttpResponseMessage response = await SendExerciseAsync(client, body, key);
            return await GetCreatedIdAsync(response);
        }

        cache.RequireConcurrentPair();
        Guid[] results = await Task.WhenAll(CreateAsync(), CreateAsync());
        Guid saved = Assert.Single(await GetExerciseIdsAsync(isolated, email));
        Assert.All(results, id => Assert.Equal(saved, id));
    }

    [RequiresDockerFact]
    [WriteGuarantee("CreateExerciseEntryCommand")]
    public async Task CreateExercise_ScopesKeysToUserAndAllowsUnkeyedWritesAsync() {
        await using WebApplicationFactory<Program> isolated = WithCache(new LosingCompletionStore());
        using HttpClient first = isolated.CreateClient();
        using HttpClient second = isolated.CreateClient();
        string firstEmail = await RegisterAsync(first);
        string secondEmail = await RegisterAsync(second);
        var body = new CreateExerciseEntryHttpRequest(DateTime.UtcNow.Date, "Running", 30, 100, Name: null, Notes: null);
        string key = Guid.NewGuid().ToString("D");

        using HttpResponseMessage a = await SendExerciseAsync(first, body, key);
        using HttpResponseMessage b = await SendExerciseAsync(second, body, key);
        using HttpResponseMessage unkeyed = await SendExerciseAsync(first, body, key: null);
        Guid firstId = await GetCreatedIdAsync(a);
        Guid secondId = await GetCreatedIdAsync(b);
        Guid unkeyedId = await GetCreatedIdAsync(unkeyed);
        Guid[] firstRows = await GetExerciseIdsAsync(isolated, firstEmail);
        Guid[] secondRows = await GetExerciseIdsAsync(isolated, secondEmail);
        Assert.Multiple(
            () => Assert.NotEqual(firstId, secondId),
            () => Assert.NotEqual(firstId, unkeyedId),
            () => Assert.Equivalent(new[] { firstId, unkeyedId }, firstRows, strict: true),
            () => Assert.Equal(secondId, Assert.Single(secondRows)));
    }

    [RequiresDockerTheory]
    [WriteGuarantee("AcceptInvitationCommand")]
    [WriteGuarantee("AcceptInvitationForCurrentUserCommand")]
    [InlineData(false)]
    [InlineData(true)]
    public async Task AcceptInvitation_WhenNotificationWriteFails_RollsBackRoleAndVersionAsync(bool withToken) {
        using HttpClient client = factory.CreateClient();
        using HttpClient recipient = factory.CreateClient();
        await RegisterAsync(client, confirm: true);
        string email = await RegisterAsync(recipient, confirm: true);
        using HttpResponseMessage offer = await client.PostAsJsonAsync("/api/v1/dietologist/invite",
            new InviteDietologistHttpRequest(email, new DietologistPermissionsHttpRequest()));
        Assert.Equal(HttpStatusCode.NoContent, offer.StatusCode);

        Guid invitationId;
        string token = Guid.NewGuid().ToString("N");
        await using (AsyncServiceScope setup = factory.Services.CreateAsyncScope()) {
            FoodDiaryDbContext db = setup.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            invitationId = (await db.DietologistInvitations.AsNoTracking().SingleAsync(i => i.DietologistEmail == email)).Id.Value;
            if (withToken) {
                // New invitation emails only contain the invitation ID. Seed a known token for the legacy endpoint.
                string hash = setup.ServiceProvider.GetRequiredService<IPasswordHasher>().Hash(token);
                await db.DietologistInvitations.Where(i => i.DietologistEmail == email)
                    .ExecuteUpdateAsync(setters => setters.SetProperty(i => i.TokenHash, hash));
            }
            if (!await db.Roles.AnyAsync(r => r.Name == RoleNames.Dietologist)) {
                db.Roles.Add(Role.Create(RoleNames.Dietologist));
            }
            await db.SaveChangesAsync();
        }

        Task<HttpResponseMessage> AcceptAsync() => withToken
            ? recipient.PostAsJsonAsync("/api/v1/dietologist/accept", new AcceptInvitationHttpRequest(invitationId, token))
            : recipient.PostAsJsonAsync($"/api/v1/dietologist/invitations/{invitationId}/accept-current-user", new { });

        InvitationSnapshot before = await ReadInvitationAsync(email, invitationId);
        Assert.Equal(new InvitationSnapshot("Pending", HasRole: false, before.Version, Notifications: 0, Audits: 0), before);
        await using (AsyncServiceScope fault = factory.Services.CreateAsyncScope()) {
            FoodDiaryDbContext db = fault.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            // Reject the real insert while leaving already committed rows from other cases intact.
            await db.Database.ExecuteSqlRawAsync("""
                ALTER TABLE "Notifications" ADD CONSTRAINT reject_acceptance
                CHECK ("Type" <> 'DietologistInvitationAccepted') NOT VALID
                """);
            try {
                using HttpResponseMessage failed = await AcceptAsync();
                Assert.Equal(HttpStatusCode.InternalServerError, failed.StatusCode);
            } finally {
                await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Notifications" DROP CONSTRAINT reject_acceptance""");
            }
        }
        Assert.Equal(before, await ReadInvitationAsync(email, invitationId));

        using HttpResponseMessage retry = await AcceptAsync();
        Assert.Equal(HttpStatusCode.NoContent, retry.StatusCode);
        Assert.Equal(new InvitationSnapshot("Accepted", HasRole: true, before.Version + 1, Notifications: 1, Audits: 1), await ReadInvitationAsync(email, invitationId));
    }

    private async Task<InvitationSnapshot> ReadInvitationAsync(string email, Guid invitationId) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = await db.Users.AsNoTracking().SingleAsync(u => u.Email == email);
        bool role = await db.UserRoles.AnyAsync(ur => ur.UserId == user.Id && ur.Role.Name == RoleNames.Dietologist);
        string status = (await db.DietologistInvitations.AsNoTracking().SingleAsync(i => i.DietologistEmail == email)).Status.ToString();
        string reference = invitationId.ToString();
        int notifications = await db.Notifications.CountAsync(n => n.ReferenceId == reference && n.Type == "DietologistInvitationAccepted");
        int audits = await db.Database.SqlQuery<int>($"""
            SELECT count(*)::int AS "Value" FROM "AuditEntries"
            WHERE "Action" = 'dietologist.invitation.accepted' AND "TargetId" = {reference}
            """).SingleAsync();
        return new InvitationSnapshot(status, role, user.SecurityVersion, notifications, audits);
    }

    private async Task<string> RegisterAsync(HttpClient client, bool confirm = false) {
        string email = $"reliability-{Guid.NewGuid():N}@example.com";
        using HttpResponseMessage register = await client.PostAsJsonAsync("/api/v1/auth/register",
            new RegisterHttpRequest(email, $"Aa1!{Guid.NewGuid():N}", "en"));
        register.EnsureSuccessStatusCode();
        AuthenticationResponseCookies.ApplyBrowserSession(client, AuthenticationResponseCookies.ReadBrowserSession(register));
        if (confirm) {
            Guid userId = (await register.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("user").GetProperty("id").GetGuid();
            using HttpResponseMessage verification = await client.PostAsJsonAsync("/api/v1/auth/verify-email",
                new { UserId = userId, Token = factory.EmailSender.GetRequiredEmailVerificationToken(email) });
            verification.EnsureSuccessStatusCode();
        }
        await client.GrantHealthTrackingConsentAsync();
        return email;
    }

    private WebApplicationFactory<Program> WithCache(IIdempotencyStore cache) =>
        factory.WithWebHostBuilder(builder => builder.ConfigureServices(services => {
            services.RemoveAll<IIdempotencyStore>();
            services.AddSingleton(cache);
        }));

    private static async Task<HttpResponseMessage> SendExerciseAsync(HttpClient client, CreateExerciseEntryHttpRequest body, string? key) {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/exercises") { Content = JsonContent.Create(body) };
        if (key is not null) {
            request.Headers.Add("Idempotency-Key", key);
        }
        return await client.SendAsync(request);
    }

    private static async Task<Guid> GetCreatedIdAsync(HttpResponseMessage response) {
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();
    }

    private static async Task<Guid[]> GetExerciseIdsAsync(WebApplicationFactory<Program> isolated, string email) {
        await using AsyncServiceScope scope = isolated.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        UserId userId = await db.Users.Where(u => u.Email == email).Select(u => u.Id).SingleAsync();
        return await db.ExerciseEntries.Where(x => x.UserId == userId).Select(x => x.Id.Value).ToArrayAsync();
    }

    [ExcludeFromCodeCoverage]
    private sealed record InvitationSnapshot(string Status, bool HasRole, long Version, int Notifications, int Audits);
}
