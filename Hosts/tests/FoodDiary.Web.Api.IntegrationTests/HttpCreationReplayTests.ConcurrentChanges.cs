using System.Data.Common;
using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Hydration.Presentation.Requests;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class HttpCreationReplayTests {
    [RequiresDockerFact]
    public async Task Hydration_TransferCommitsBeforeInsert_RejectsWriteToRetiredDiaryAsync() {
        var pause = new BeforeDiaryInsert("HydrationEntries");
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(pause))));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        DiaryTransferRace diary = await DiaryTransferRace.SeedAsync(db);
        using HttpClient client = Client(host, diary.Source);
        pause.Transfer = token => diary.TransferAsync(host.Services, token);

        using HttpResponseMessage rejected = await PostAsync(client, "/api/v1/hydrations",
            new CreateHydrationEntryHttpRequest(DateTime.UtcNow.Date, 250), Guid.NewGuid().ToString("D"));

        Assert.Null(pause.Transfer);
        await AssertConflictAsync(rejected, "Concurrency.Conflict");
        Assert.False(await db.HydrationEntries.IgnoreQueryFilters().AnyAsync(
            entry => entry.UserId == diary.Source.Id || entry.UserId == diary.Target.Id));
    }

    [RequiresDockerFact]
    public async Task Exercise_TransferCommitsBeforeInsert_RejectsWriteToRetiredDiaryAsync() {
        var pause = new BeforeDiaryInsert("ExerciseEntries");
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(pause))));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        DiaryTransferRace diary = await DiaryTransferRace.SeedAsync(db);
        using HttpClient client = Client(host, diary.Source);
        pause.Transfer = token => diary.TransferAsync(host.Services, token);

        using HttpResponseMessage rejected = await PostAsync(client, "/api/v1/exercises",
            new { DateTime.UtcNow.Date, ExerciseType = "Walking", DurationMinutes = 30, CaloriesBurned = 100 },
            Guid.NewGuid().ToString("D"));

        Assert.Null(pause.Transfer);
        await AssertConflictAsync(rejected, "Concurrency.Conflict");
        Assert.False(await db.ExerciseEntries.IgnoreQueryFilters().AnyAsync(
            entry => entry.UserId == diary.Source.Id || entry.UserId == diary.Target.Id));
    }

    [RequiresDockerFact]
    public async Task DiaryTransfer_ExerciseAlreadyStored_BlocksRetirementAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        DiaryTransferRace diary = await DiaryTransferRace.SeedAsync(db);
        using HttpClient client = Client(factory, diary.Source);
        using HttpResponseMessage created = await PostAsync(client, "/api/v1/exercises",
            new { DateTime.UtcNow.Date, ExerciseType = "Walking", DurationMinutes = 30, CaloriesBurned = 100 },
            Guid.NewGuid().ToString("D"));
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);

        await diary.AssertBlockedAsync(factory.Services, CancellationToken.None);

        Assert.True(await db.Users.AsNoTracking().AnyAsync(user => user.Id == diary.Source.Id && user.DeletedAt == null));
        Assert.True(await db.ExerciseEntries.AnyAsync(entry => entry.UserId == diary.Source.Id));
    }

    [RequiresDockerFact]
    public async Task DiaryTransfer_AllBlockingPersonalTablesHaveInsertGuardsAsync() {
        var capture = new BlockingRecordsQuery();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(capture))));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        DiaryTransferRace diary = await DiaryTransferRace.SeedAsync(db);
        ITelegramDiaryTransferReader reader = scope.ServiceProvider.GetRequiredService<ITelegramDiaryTransferReader>();
        await reader.ReadAsync(diary.Source.Id, diary.Target.Id, CancellationToken.None);

        // Match the actual blocking query so adding a new type of record requires a deliberate write policy.
        // Account lifecycle and provider billing history have their own write paths.
        string sql = Assert.IsType<string>(capture.Sql);
        string[] expected = [.. db.Model.GetEntityTypes().Select(type => type.GetTableName()).OfType<string>()
            .Where(table => table is not ("Users" or "BillingSubscriptions" or "BillingPayments" or "BillingCancellations"))
            .Where(table => sql.Contains($"\"{table}\"", StringComparison.Ordinal))
            .Distinct(StringComparer.Ordinal).Order(StringComparer.Ordinal)];
        Assert.Contains("ExerciseEntries", expected, StringComparer.Ordinal);
        string[] guarded = await db.Database.SqlQueryRaw<string>("""
            SELECT rel.relname::text AS "Value"
            FROM pg_trigger t JOIN pg_class rel ON t.tgrelid = rel.oid
            WHERE t.tgname = 'guard_blocking_diary_insert' AND t.tgenabled IN ('O', 'A')
              AND pg_table_is_visible(rel.oid) AND (t.tgtype & 7) = 7
            """).ToArrayAsync();
        Assert.Equal(expected, guarded.Order(StringComparer.Ordinal), StringComparer.Ordinal);
    }

    [RequiresDockerFact]
    public async Task DiaryTransfer_EachGuardedOwnerHasAValidatedForeignKeyAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        // A guard locks existing users and rejects retired diaries. A missing owner must still
        // produce the native FK violation for every column the guard checks.
        string[] missing = await db.Database.SqlQueryRaw<string>("""
            SELECT rel.relname::text || '.' || owner_column AS "Value"
            FROM pg_trigger t JOIN pg_class rel ON t.tgrelid = rel.oid
            CROSS JOIN LATERAL unnest(CASE rel.relname
                WHEN 'RecommendationComments' THEN ARRAY['AuthorUserId']
                WHEN 'Recommendations' THEN ARRAY['ClientUserId', 'DietologistUserId']
                WHEN 'DietologistInvitations' THEN ARRAY['ClientUserId', 'DietologistUserId']
                ELSE ARRAY['UserId']
            END) AS owners(owner_column)
            WHERE t.tgname IN ('guard_diary_insert', 'guard_blocking_diary_insert')
              AND pg_table_is_visible(rel.oid)
              AND NOT EXISTS (
                  SELECT 1 FROM pg_constraint c
                  JOIN pg_attribute a ON a.attrelid = rel.oid AND c.conkey = ARRAY[a.attnum]
                  WHERE c.contype = 'f' AND c.convalidated AND c.conrelid = rel.oid
                    AND c.confrelid = '"Users"'::regclass AND a.attname = owner_column
              )
            """).ToArrayAsync();
        Assert.Empty(missing);
    }

    [RequiresDockerFact]
    public async Task DiaryTransfer_AllParticipantsHaveInsertGuardsAndConcurrencyChecksAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var tables = new Dictionary<string, string[]>(StringComparer.Ordinal) {
            ["BodyMetrics"] = ["WeightEntries", "WaistEntries"],
            ["Hydration"] = ["HydrationEntries"],
            ["Images"] = ["ImageAssets"],
            ["Meals"] = ["Meals"],
            ["Products"] = ["Products"],
            ["Recipes"] = ["Recipes"],
        };
        string[] participants = [.. scope.ServiceProvider.GetServices<ITelegramDiaryContentTransfer>()
            .Select(p => p.GetType().Assembly.GetName().Name!.Split('.')[2]).Order(StringComparer.Ordinal)];
        Assert.Equal(tables.Keys.Order(StringComparer.Ordinal), participants, StringComparer.Ordinal);
        string[] guarded = await db.Database.SqlQueryRaw<string>("""
            SELECT rel.relname::text AS "Value"
            FROM pg_trigger t JOIN pg_class rel ON t.tgrelid = rel.oid
            WHERE t.tgname = 'guard_diary_insert' AND t.tgenabled IN ('O', 'A')
              AND pg_table_is_visible(rel.oid) AND (t.tgtype & 7) = 7
            """).ToArrayAsync();
        Assert.Equal(tables.Values.SelectMany(names => names).Order(StringComparer.Ordinal), guarded.Order(StringComparer.Ordinal), StringComparer.Ordinal);
        foreach (string table in guarded) {
            Assert.Contains(db.Model.GetEntityTypes(), type => string.Equals(type.GetTableName(), table, StringComparison.Ordinal) &&
                type.GetProperties().Any(property => property.IsConcurrencyToken && property.Name is "UserId" or "xmin"));
        }
    }

    [RequiresDockerFact]
    public async Task UploadUrl_AtExpiryReturnsConflictAndKeepsTheOriginalReservationAsync() {
        var clock = new ReplayClock();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder => builder.ConfigureServices(services => {
            services.RemoveAll<TimeProvider>();
            services.AddSingleton<TimeProvider>(clock);
            services.RemoveAll<IIdempotencyStore>();
            services.AddSingleton<IIdempotencyStore>(new InMemoryIdempotencyStore(clock));
        }));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = await CreateUserAsync(db);
        using HttpClient client = Client(host, user);
        string key = Guid.NewGuid().ToString("D");
        var body = new { fileName = "test.jpg", contentType = "image/jpeg", fileSizeBytes = 128 };
        const string route = "/api/v1/images/upload-url";
        using HttpResponseMessage created = await PostAsync(client, route, body, key);
        created.EnsureSuccessStatusCode();
        JsonElement first = await created.Content.ReadFromJsonAsync<JsonElement>();
        DateTimeOffset expiry = first.GetProperty("expiresAtUtc").GetDateTimeOffset();
        clock.Now = expiry.AddSeconds(-1);
        using HttpResponseMessage valid = await PostAsync(client, route, body, key);
        valid.EnsureSuccessStatusCode();
        Assert.True(JsonElement.DeepEquals(first, await valid.Content.ReadFromJsonAsync<JsonElement>()));

        clock.Now = expiry;
        using HttpResponseMessage expired = await PostAsync(client, route, body, key);
        await AssertConflictAsync(expired, "Idempotency.ResponseExpired");
        clock.Now = expiry.AddMinutes(1);
        using HttpResponseMessage repeated = await PostAsync(client, route, body, key);
        await AssertConflictAsync(repeated, "Idempotency.ResponseExpired");
        Assert.Equal(1, await db.ImageAssets.CountAsync(asset => asset.UserId == user.Id));
    }

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Dietologist.Application.Commands.BulkCreateRecommendations.BulkCreateRecommendationsCommand")]
    public async Task BulkRecommendations_ConcurrentDifferentTextsBindOneKeyBeforeWritingAnyRecipientAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User specialist = await CreateUserAsync(db);
        using HttpClient doctor = Client(factory, specialist, RoleNames.Dietologist);
        if (!await db.Roles.AnyAsync(r => r.Name == RoleNames.Dietologist)) {
            db.Roles.Add(Role.Create(RoleNames.Dietologist));
            await db.SaveChangesAsync();
        }
        async Task<Guid> ConnectAsync() {
            User user = await CreateUserAsync(db);
            using HttpClient client = Client(factory, user);
            using HttpResponseMessage invite = await client.PostAsJsonAsync("/api/v1/dietologist/invite",
                new InviteDietologistHttpRequest(specialist.Email!, new DietologistPermissionsHttpRequest()));
            invite.EnsureSuccessStatusCode();
            Guid invitation = await db.DietologistInvitations.Where(i => i.ClientUserId == user.Id).Select(i => i.Id.Value).SingleAsync();
            using HttpResponseMessage accepted = await doctor.PostAsJsonAsync(
                $"/api/v1/dietologist/invitations/{invitation}/accept-current-user", new { });
            accepted.EnsureSuccessStatusCode();
            return user.Id.Value;
        }
        Guid first = await ConnectAsync();
        Guid second = await ConnectAsync();
        string key = Guid.NewGuid().ToString("N");
        Task<HttpResponseMessage> SendAsync(string text, params Guid[] clientUserIds) =>
            doctor.PostAsJsonAsync("/api/v1/dietologist/recommendations/bulk", new { text, clientUserIds, idempotencyKey = key });

        Task<HttpResponseMessage> a = SendAsync("A", first);
        Task<HttpResponseMessage> b = SendAsync("B", second);
        await Task.WhenAll(a, b);
        using HttpResponseMessage resultA = await a;
        using HttpResponseMessage resultB = await b;
        bool aWon = resultA.IsSuccessStatusCode;
        Assert.Equal(HttpStatusCode.OK, (aWon ? resultA : resultB).StatusCode);
        await AssertConflictAsync(aWon ? resultB : resultA, "Dietologist.BulkContentConflict");
        string original = aWon ? "A" : "B";
        using HttpResponseMessage incompatible = await SendAsync("C", first, second);
        await AssertConflictAsync(incompatible, "Dietologist.BulkContentConflict");
        IQueryable<string> stored = db.Recommendations.AsNoTracking().Where(r => r.DietologistUserId == specialist.Id).Select(r => r.Text);
        Assert.Equal(original, await stored.SingleAsync());

        using HttpResponseMessage resume = await SendAsync(original, first, second);
        resume.EnsureSuccessStatusCode();
        using HttpResponseMessage replay = await SendAsync(original, second, first);
        replay.EnsureSuccessStatusCode();
        Assert.Equal([original, original], await stored.ToArrayAsync());
    }

    [ExcludeFromCodeCoverage]
    private sealed class ReplayClock : TimeProvider {
        public DateTimeOffset Now { get; set; } = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    [ExcludeFromCodeCoverage]
    private sealed class BlockingRecordsQuery : DbCommandInterceptor {
        public string? Sql { get; private set; }

        public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            if (command.CommandText.Contains("\"ExerciseEntries\"", StringComparison.Ordinal)) {
                Sql = command.CommandText;
            }
            return ValueTask.FromResult(result);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class BeforeDiaryInsert(string table) : DbCommandInterceptor {
        public Func<CancellationToken, Task>? Transfer { get; set; }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            if (Transfer is { } transfer && command.CommandText.Contains($"INSERT INTO \"{table}\"", StringComparison.Ordinal)) {
                Transfer = null;
                await transfer(cancellationToken);
            }
            return result;
        }
    }
}
