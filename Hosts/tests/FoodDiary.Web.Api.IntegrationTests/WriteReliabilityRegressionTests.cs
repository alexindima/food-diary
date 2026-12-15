using System.Net;
using System.Text.Json;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Contracts.Commands.ProcessBillingWebhookInbox;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Commands.EnsureUserPremiumRole;
using FoodDiary.Modules.Users.Contracts.Commands.RemoveUserPremiumRole;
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
using Npgsql;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class WriteReliabilityRegressionTests(PostgresApiWebApplicationFactory factory)
    : IClassFixture<PostgresApiWebApplicationFactory> {
    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Exercises.Application.Commands.CreateExerciseEntry.CreateExerciseEntryCommand")]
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
    [WriteGuarantee("FoodDiary.Modules.Exercises.Application.Commands.CreateExerciseEntry.CreateExerciseEntryCommand")]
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
    [WriteGuarantee("FoodDiary.Modules.Exercises.Application.Commands.CreateExerciseEntry.CreateExerciseEntryCommand")]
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
    [WriteGuarantee("FoodDiary.Modules.Exercises.Application.Commands.CreateExerciseEntry.CreateExerciseEntryCommand")]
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

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.InviteDietologist.InviteDietologistCommand")]
    public async Task InviteDietologist_ParallelUnkeyedInvites_CreateOneOfferAndNotificationAsync() {
        using HttpClient client = factory.CreateClient();
        using HttpClient recipient = factory.CreateClient();
        string owner = await RegisterAsync(client, confirm: true);
        string email = await RegisterAsync(recipient, confirm: true);
        var offer = new InviteDietologistHttpRequest(email, new DietologistPermissionsHttpRequest());
        const string route = "/api/v1/dietologist/invite";
        Task<HttpResponseMessage> first = client.PostAsJsonAsync(route, offer);
        Task<HttpResponseMessage> second = client.PostAsJsonAsync(route, offer);
        await Task.WhenAll(first, second);
        using HttpResponseMessage response1 = await first;
        using HttpResponseMessage response2 = await second;
        Assert.Equal([HttpStatusCode.NoContent, HttpStatusCode.Conflict],
            new[] { response1.StatusCode, response2.StatusCode }.Order().ToArray());

        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        UserId userId = (await db.Users.AsNoTracking().SingleAsync(u => u.Email == owner)).Id;
        string reference = (await db.DietologistInvitations.AsNoTracking().SingleAsync(i => i.DietologistEmail == email)).Id.Value.ToString();
        Assert.Equal(1, await db.Notifications.CountAsync(n => n.ReferenceId == reference));
        IDietologistInvitationCreationRepository invitations = scope.ServiceProvider.GetRequiredService<IDietologistInvitationCreationRepository>();
        await Assert.ThrowsAsync<InvalidOperationException>(() => invitations.LockClientAsync(userId, CancellationToken.None));
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Users.Contracts.Commands.EnsureUserPremiumRole.EnsureUserPremiumRoleCommand")]
    [WriteGuarantee("FoodDiary.Modules.Users.Contracts.Commands.RemoveUserPremiumRole.RemoveUserPremiumRoleCommand")]
    public async Task PremiumRoleCommands_RejectDispatchOutsideTheBillingTransactionAsync() {
        using HttpClient client = factory.CreateClient();
        string owner = await RegisterAsync(client, confirm: true);
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        UserId userId = (await db.Users.AsNoTracking().SingleAsync(u => u.Email == owner)).Id;
        ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
        await Assert.ThrowsAsync<InvalidOperationException>(() => sender.Send(new EnsureUserPremiumRoleCommand(userId, DateTime.UtcNow.AddDays(1)), CancellationToken.None));
        await Assert.ThrowsAsync<InvalidOperationException>(() => sender.Send(new RemoveUserPremiumRoleCommand(userId), CancellationToken.None));
        Assert.False(await db.UserRoles.AnyAsync(role => role.UserId == userId && role.Role.Name == RoleNames.Premium));
    }

    [RequiresDockerFact]
    public async Task ProcessBillingWebhookInbox_LastFailedAttemptStopsAutomaticRetriesAsync() {
        DateTime now = DateTime.UtcNow.AddDays(-2);
        var item = BillingWebhookEvent.CreateReceived("Paddle", $"evt_{Guid.NewGuid():N}", "transaction.completed", externalObjectId: null, now, "{}", "[]");
        for (int attempt = 1; attempt < BillingWebhookEvent.MaximumAttempts; attempt++) {
            item.MarkFailed(now, "failed");
            now = item.NextAttemptAtUtc!.Value;
        }
        await using (AsyncServiceScope setup = factory.Services.CreateAsyncScope()) {
            FoodDiaryDbContext db = setup.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
            db.BillingWebhookEvents.Add(item);
            await db.SaveChangesAsync();
        }
        await using (AsyncServiceScope execution = factory.Services.CreateAsyncScope()) {
            ISender sender = execution.ServiceProvider.GetRequiredService<ISender>();
            BillingWebhookInboxRunResult result = await sender.Send(new ProcessBillingWebhookInboxCommand(100), CancellationToken.None);
            Assert.Equal(1, result.Failed);
        }
        await using AsyncServiceScope verification = factory.Services.CreateAsyncScope();
        BillingWebhookInboxRunResult retry = await verification.ServiceProvider.GetRequiredService<ISender>().Send(new ProcessBillingWebhookInboxCommand(100), CancellationToken.None);
        Assert.Equal(0, retry.Failed);
        FoodDiaryDbContext persisted = verification.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        BillingWebhookEvent row = await persisted.BillingWebhookEvents.AsNoTracking().SingleAsync(e => e.EventId == item.EventId);
        Assert.Equal(BillingWebhookEvent.FailedStatus, row.Status);
        Assert.Equal(BillingWebhookEvent.MaximumAttempts, row.AttemptCount);
        Assert.Null(row.NextAttemptAtUtc);
    }

    [RequiresDockerTheory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public async Task InviteOrRevokeAndAccept_SerializeOnTheSameClientAsync(bool withToken, bool revoke) {
        using HttpClient client = factory.CreateClient();
        using HttpClient recipient = factory.CreateClient();
        string owner = await RegisterAsync(client, confirm: true);
        string email = await RegisterAsync(recipient, confirm: true);
        string other = $"another-{Guid.NewGuid():N}@example.com";
        using HttpResponseMessage first = await InviteAsync(client, email);
        Assert.Equal(HttpStatusCode.NoContent, first.StatusCode);

        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        UserId ownerId = (await db.Users.AsNoTracking().SingleAsync(u => u.Email == owner)).Id;
        (Guid id, string token) = await PrepareAcceptanceAsync(scope.ServiceProvider, email, withToken);
        await db.Database.OpenConnectionAsync();
        var gate = (NpgsqlConnection)db.Database.GetDbConnection();
        await using NpgsqlTransaction transaction = await gate.BeginTransactionAsync();
        await using var hold = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", gate, transaction);
        hold.Parameters.AddWithValue($"dietologist:invitation:{ownerId.Value:N}");
        await hold.ExecuteNonQueryAsync();

        Task<HttpResponseMessage> clientAction = revoke
            ? client.DeleteAsync($"/api/v1/dietologist/relationship?expectedInvitationId={id}")
            : InviteAsync(client, other);
        Task<HttpResponseMessage> accept = AcceptAsync(recipient, id, token, withToken);
        bool bothWaiting;
        try {
            bothWaiting = await WaitForBothRequestsAsync(gate, transaction, clientAction, accept);
        } finally {
            await transaction.RollbackAsync();
        }
        using HttpResponseMessage changed = await clientAction;
        using HttpResponseMessage accepted = await accept;
        Assert.True(bothWaiting, "Both transitions must acquire the same client lock before deciding.");
        Assert.Equal(1, await db.DietologistInvitations.CountAsync(i => i.ClientUserId == ownerId));
        InvitationSnapshot snapshot = await ReadInvitationAsync(email, id);
        if (revoke) {
            Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
            Assert.True(accepted.StatusCode is HttpStatusCode.NoContent or HttpStatusCode.NotFound);
            Assert.Equal("Revoked", snapshot.Status);
            Assert.Equal(accepted.IsSuccessStatusCode ? 1 : 0, snapshot.Notifications);
            using HttpResponseMessage after = await client.GetAsync("/api/v1/dietologist/relationship");
            Assert.Equal(HttpStatusCode.NoContent, after.StatusCode);
        } else {
            Assert.Equal(HttpStatusCode.Conflict, changed.StatusCode);
            Assert.Equal(HttpStatusCode.NoContent, accepted.StatusCode);
            Assert.Equal("Accepted", snapshot.Status);
            Assert.Equal(1, snapshot.Notifications);
        }
    }

    private static async Task<bool> WaitForBothRequestsAsync(NpgsqlConnection gate, NpgsqlTransaction transaction,
        Task<HttpResponseMessage> clientAction, Task<HttpResponseMessage> accept) {
        // Observe actual lock contention instead of guessing which request the scheduler started first.
        await using var waiters = new NpgsqlCommand("""
            SELECT count(*) FROM pg_locks waiting JOIN pg_locks held
              USING (locktype, database, classid, objid, objsubid)
            WHERE held.pid = pg_backend_pid() AND held.locktype = 'advisory' AND held.granted AND NOT waiting.granted
            """, gate, transaction);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        while (!clientAction.IsCompleted && !accept.IsCompleted) {
            if (await waiters.ExecuteScalarAsync(timeout.Token) is long count && count == 2) {
                return true;
            }
            await Task.Delay(20, timeout.Token);
        }
        return false;
    }

    [RequiresDockerFact]
    public async Task CompetingInvitations_CloseThePendingSlotBeforeASecondOfferCanBeAcceptedAsync() {
        using HttpClient client = factory.CreateClient();
        using HttpClient recipient = factory.CreateClient();
        using HttpClient other = factory.CreateClient();
        string ownerEmail = await RegisterAsync(client, confirm: true);
        string email = await RegisterAsync(recipient, confirm: true);
        string secondEmail = await RegisterAsync(other, confirm: true);
        using HttpResponseMessage offer = await InviteAsync(client, email);
        using HttpResponseMessage competing = await InviteAsync(client, secondEmail);
        Assert.Equal(HttpStatusCode.NoContent, offer.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, competing.StatusCode);

        await using AsyncServiceScope setup = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = setup.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        (Guid firstId, string token) = await PrepareAcceptanceAsync(setup.ServiceProvider, email, withToken: true);
        await db.DietologistInvitations.Where(i => i.DietologistEmail == email)
            .ExecuteUpdateAsync(update => update.SetProperty(i => i.ExpiresAtUtc, DateTime.UtcNow.AddDays(-1)));
        using HttpResponseMessage replacement = await InviteAsync(client, secondEmail);
        Assert.Equal(HttpStatusCode.NoContent, replacement.StatusCode);
        (Guid secondId, string secondToken) = await PrepareAcceptanceAsync(setup.ServiceProvider, secondEmail, withToken: false);
        using HttpResponseMessage stale = await AcceptAsync(recipient, firstId, token, withToken: true);
        using HttpResponseMessage accepted = await AcceptAsync(other, secondId, secondToken, withToken: false);
        Assert.Equal(HttpStatusCode.NotFound, stale.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, accepted.StatusCode);

        UserId ownerId = (await db.Users.AsNoTracking().SingleAsync(u => u.Email == ownerEmail)).Id;
        Assert.Equal(2, await db.DietologistInvitations.CountAsync(i => i.ClientUserId == ownerId));
        InvitationSnapshot x = await ReadInvitationAsync(email, firstId);
        InvitationSnapshot y = await ReadInvitationAsync(secondEmail, secondId);
        Assert.Equal("Expired", x.Status);
        Assert.Equal("Accepted", y.Status);
        Assert.False(x.HasRole);
        Assert.True(y.HasRole);
        Assert.Equal(1, x.Notifications + y.Notifications);
        Assert.Equal(1, x.Audits + y.Audits);
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.DeclineInvitation.DeclineInvitationCommand")]
    public async Task DeclineByToken_ClosesTheRelationshipAndInvalidatesTheOfferAsync() {
        using HttpClient owner = factory.CreateClient();
        using HttpClient recipient = factory.CreateClient();
        await RegisterAsync(owner, confirm: true);
        string email = await RegisterAsync(recipient, confirm: true);
        using HttpResponseMessage offer = await InviteAsync(owner, email);
        Assert.Equal(HttpStatusCode.NoContent, offer.StatusCode);
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        (Guid id, string token) = await PrepareAcceptanceAsync(scope.ServiceProvider, email, withToken: true);
        using HttpResponseMessage decline = await recipient.PostAsJsonAsync(
            "/api/v1/dietologist/decline", new DeclineInvitationHttpRequest(id, token));
        Assert.Equal(HttpStatusCode.NoContent, decline.StatusCode);
        Assert.Equal("Declined", (await ReadInvitationAsync(email, id)).Status);
        using HttpResponseMessage stale = await AcceptAsync(recipient, id, token, withToken: false);
        Assert.Equal(HttpStatusCode.NotFound, stale.StatusCode);
        using HttpResponseMessage after = await owner.GetAsync("/api/v1/dietologist/relationship");
        Assert.Equal(HttpStatusCode.NoContent, after.StatusCode);
    }

    private static Task<HttpResponseMessage> InviteAsync(HttpClient client, string email) =>
        client.PostAsJsonAsync("/api/v1/dietologist/invite", new InviteDietologistHttpRequest(email, new DietologistPermissionsHttpRequest()));

    private static Task<HttpResponseMessage> AcceptAsync(HttpClient recipient, Guid invitationId, string token, bool withToken) =>
        withToken
            ? recipient.PostAsJsonAsync("/api/v1/dietologist/accept", new AcceptInvitationHttpRequest(invitationId, token))
            : recipient.PostAsJsonAsync($"/api/v1/dietologist/invitations/{invitationId}/accept-current-user", new { });

    private static async Task<(Guid Id, string Token)> PrepareAcceptanceAsync(IServiceProvider services, string email, bool withToken) {
        FoodDiaryDbContext db = services.GetRequiredService<FoodDiaryDbContext>();
        Guid id = (await db.DietologistInvitations.AsNoTracking().SingleAsync(i => i.DietologistEmail == email)).Id.Value;
        string token = Guid.NewGuid().ToString("N");
        if (withToken) {
            // New invitation emails only contain the invitation ID. Seed a known token for the legacy endpoint.
            string hash = services.GetRequiredService<IPasswordHasher>().Hash(token);
            await db.DietologistInvitations.Where(i => i.DietologistEmail == email)
                .ExecuteUpdateAsync(setters => setters.SetProperty(i => i.TokenHash, hash));
        }
        if (!await db.Roles.AnyAsync(r => r.Name == RoleNames.Dietologist)) {
            db.Roles.Add(Role.Create(RoleNames.Dietologist));
            await db.SaveChangesAsync();
        }
        return (id, token);
    }

    [RequiresDockerTheory]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.AcceptInvitation.AcceptInvitationCommand")]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.AcceptInvitationForCurrentUser.AcceptInvitationForCurrentUserCommand")]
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

        await using AsyncServiceScope setup = factory.Services.CreateAsyncScope();
        (Guid invitationId, string token) = await PrepareAcceptanceAsync(setup.ServiceProvider, email, withToken);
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
                using HttpResponseMessage failed = await AcceptAsync(recipient, invitationId, token, withToken);
                Assert.Equal(HttpStatusCode.InternalServerError, failed.StatusCode);
            } finally {
                await db.Database.ExecuteSqlRawAsync("""ALTER TABLE "Notifications" DROP CONSTRAINT reject_acceptance""");
            }
        }
        Assert.Equal(before, await ReadInvitationAsync(email, invitationId));

        using HttpResponseMessage retry = await AcceptAsync(recipient, invitationId, token, withToken);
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
