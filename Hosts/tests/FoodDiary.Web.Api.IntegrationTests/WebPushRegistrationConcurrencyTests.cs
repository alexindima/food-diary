using System.Globalization;
using System.Net;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Presentation.Requests;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class WebPushRegistrationConcurrencyTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    private const string Route = "/api/v1/notifications/push/subscription";

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    [WriteGuarantee("FoodDiary.Modules.Notifications.Application.Commands.UpsertWebPushSubscription.UpsertWebPushSubscriptionCommand")]
    [WriteGuarantee("FoodDiary.Modules.Notifications.Application.Commands.RemoveWebPushSubscription.RemoveWebPushSubscriptionCommand")]
    public async Task ParallelRegistrationsAndRemovalsSerializeBeforeReadingTheDeviceLimitAsync(bool remove) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"push-{Guid.NewGuid():N}@example.com", "hash");
        string prefix = $"https://push.example.com/{user.Id.Value:N}/";
        db.Users.Add(user);
        for (int i = 0; i < 9; i++) {
            db.WebPushSubscriptions.Add(WebPushSubscription.Create(user.Id, prefix + i.ToString(CultureInfo.InvariantCulture), "key", "auth"));
        }
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        using HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
        await db.Database.OpenConnectionAsync();
        var gate = (NpgsqlConnection)db.Database.GetDbConnection();
        await using NpgsqlTransaction transaction = await gate.BeginTransactionAsync();
        await using var hold = new NpgsqlCommand("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", gate, transaction);
        hold.Parameters.AddWithValue($"notifications:web-push:{user.Id.Value:N}");
        await hold.ExecuteNonQueryAsync();

        DateTime expires = DateTime.UtcNow.Date.AddDays(7);
        using var deletion = new HttpRequestMessage(HttpMethod.Delete, Route) {
            Content = JsonContent.Create(new RemoveWebPushSubscriptionHttpRequest(prefix + "0")),
        };
        Task<HttpResponseMessage> first = RegisterAsync("first");
        Task<HttpResponseMessage> second = remove ? client.SendAsync(deletion) : RegisterAsync("second");
        bool bothWaiting;
        try {
            bothWaiting = await WaitForBothRequestsAsync(gate, transaction, first, second);
        } finally {
            await transaction.RollbackAsync();
        }
        using HttpResponseMessage firstResponse = await first;
        using HttpResponseMessage secondResponse = await second;
        Assert.Equal(HttpStatusCode.NoContent, firstResponse.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, secondResponse.StatusCode);
        Assert.True(bothWaiting, "Both commands must serialize on this user before reading subscriptions.");
        List<WebPushSubscription> devices = await db.WebPushSubscriptions.AsNoTracking().Where(x => x.UserId == user.Id).ToListAsync();
        Assert.Equal(remove ? 9 : 10, devices.Count);
        Assert.Contains(devices, device => string.Equals(device.Endpoint, prefix + "first", StringComparison.Ordinal) && device.ExpirationTimeUtc == expires);
        if (remove) {
            Assert.DoesNotContain(devices, device => string.Equals(device.Endpoint, prefix + "0", StringComparison.Ordinal));
        } else {
            Assert.Contains(devices, device => string.Equals(device.Endpoint, prefix + "second", StringComparison.Ordinal));
        }

        Task<HttpResponseMessage> RegisterAsync(string name) =>
            client.PutAsJsonAsync(Route, new UpsertWebPushSubscriptionHttpRequest(prefix + name, expires,
                new UpsertWebPushSubscriptionKeysHttpRequest("key", "auth"), "en", "Browser"));
    }

    private static async Task<bool> WaitForBothRequestsAsync(NpgsqlConnection gate, NpgsqlTransaction transaction,
        Task<HttpResponseMessage> first, Task<HttpResponseMessage> second) {
        await using var waiters = new NpgsqlCommand("""
            SELECT count(*) FROM pg_locks waiting JOIN pg_locks held
              USING (locktype, database, classid, objid, objsubid)
            WHERE held.pid = pg_backend_pid() AND held.locktype = 'advisory' AND held.granted AND NOT waiting.granted
            """, gate, transaction);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        while (!first.IsCompleted && !second.IsCompleted) {
            if (await waiters.ExecuteScalarAsync(timeout.Token) is long count && count == 2) {
                return true;
            }
            await Task.Delay(20, timeout.Token);
        }
        return false;
    }
}
