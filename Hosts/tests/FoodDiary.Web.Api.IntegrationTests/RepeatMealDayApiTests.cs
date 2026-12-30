using System.Data.Common;
using System.Net;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Favorites.Presentation.Features.FavoriteMeals.Requests;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Responses;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class RepeatMealDayApiTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    private const string Repeat = "/api/v1/meals/repeat-day";
    private const string Undo = Repeat + "/undo";
    private const string Zone = "America/New_York";
    private static readonly DateTime Source = new(2026, 3, 7, 0, 0, 0, DateTimeKind.Utc);
    private static readonly DateTime Target = Source.AddDays(1);

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Meals.Application.Commands.RepeatMealDay.RepeatMealDayCommand")]
    [WriteGuarantee("FoodDiary.Modules.Meals.Application.Commands.UndoRepeatedMealDay.UndoRepeatedMealDayCommand")]
    public async Task RepeatDay_PreservesWallClockAndPortions_ReplaysAndUndoesOnlyOwnedCopiesAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        (User owner, RepeatMealDayHttpRequest request) = await SeedAsync(db);
        (User other, _) = await SeedAsync(db);
        Meal existing = NewMeal(owner, Target.AddHours(18), MealType.Dinner, 600);
        db.Add(existing);
        await db.SaveChangesAsync();
        request = request with { TargetMeals = [new(existing.Id.Value, existing.GetEditRevision())] };
        using HttpClient client = Client(owner, Guid.NewGuid().ToString("N"));
        RepeatedMealDayHttpResponse receipt = await RepeatAsync(client, request);
        Assert.Equal(2, receipt.Count);
        Assert.False(string.IsNullOrWhiteSpace(receipt.UndoToken));
        Assert.Equal(DateTimeKind.Utc, receipt.UndoUntilUtc.Kind);
        Assert.Equal(receipt, await RepeatAsync(client, request));
        using HttpResponseMessage mismatch = await client.PostAsJsonAsync(Repeat, request with { Items = [request.Items[0]] });
        Assert.Equal(HttpStatusCode.Conflict, mismatch.StatusCode);
        Meal[] meals = await Copies(db, owner).OrderBy(meal => meal.Date).ToArrayAsync();
        Assert.Equal(3, meals.Length);
        // 01:45 before the DST jump and 08:30 after it have different UTC offsets.
        Assert.Equal(Target.AddHours(6).AddMinutes(45), meals[0].Date);
        Assert.Equal(Target.AddHours(12).AddMinutes(30), meals[1].Date);
        Assert.Equal(100, meals[0].TotalCalories);
        Assert.Equal(450, meals[1].TotalCalories);
        Assert.Null(meals[0].Comment);
        Assert.Equal(existing.Id, meals[2].Id);

        var undo = new UndoRepeatedMealDayHttpRequest(receipt.UndoToken);
        using HttpClient foreign = Client(other);
        using HttpResponseMessage forbidden = await foreign.PostAsJsonAsync(Undo, undo);
        Assert.Equal(HttpStatusCode.Conflict, forbidden.StatusCode);
        Assert.Equal(3, await Copies(db, owner).CountAsync());
        using HttpClient fresh = Client(owner);
        using HttpResponseMessage undone = await fresh.PostAsJsonAsync(Undo, undo);
        Assert.Equal(HttpStatusCode.OK, undone.StatusCode);
        Assert.Equal(2, (await undone.Content.ReadFromJsonAsync<UndoneMealDayHttpResponse>())!.Count);
        using HttpResponseMessage twice = await fresh.PostAsJsonAsync(Undo, undo);
        Assert.Equal(HttpStatusCode.Conflict, twice.StatusCode);
        Assert.Equal(existing.Id, (await Copies(db, owner).SingleAsync()).Id);
        Assert.Equal(3, await db.Meals.CountAsync(meal => meal.UserId == owner.Id));
    }

    [RequiresDockerFact]
    public async Task RepeatDay_FailureBeforeCommit_RollsBackCopiesAndAllowsRetryWithSameKeyAsync() {
        var fault = new FailCommit();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(fault))));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        (User owner, RepeatMealDayHttpRequest request) = await SeedAsync(db);
        using HttpClient client = Client(owner, Guid.NewGuid().ToString("N"), host);
        fault.Armed = true;
        await ExpectAsync(client, request, HttpStatusCode.InternalServerError);
        Assert.False(fault.Armed);
        Assert.False(await Copies(db, owner).AnyAsync());
        Assert.False(await db.AchievementEvaluationOutbox.AnyAsync(entry => entry.UserId == owner.Id));
        Assert.Equal(2, (await RepeatAsync(client, request)).Count);
        Assert.Equal(2, await Copies(db, owner).CountAsync());
        Assert.True(await db.AchievementEvaluationOutbox.AnyAsync(entry => entry.UserId == owner.Id));
    }

    [RequiresDockerFact]
    public async Task RepeatDay_ChangedCopy_RefusesEntireUndoAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        (User owner, RepeatMealDayHttpRequest request) = await SeedAsync(db);
        using HttpClient client = Client(owner);
        RepeatedMealDayHttpResponse receipt = await RepeatAsync(client, request);
        Meal edited = await Copies(db, owner).OrderByDescending(meal => meal.Date).FirstAsync();
        edited.UpdateComment("Keep this change");
        await db.SaveChangesAsync();
        using HttpResponseMessage response = await client.PostAsJsonAsync(Undo, new UndoRepeatedMealDayHttpRequest(receipt.UndoToken));
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(2, await Copies(db, owner).CountAsync());
        Assert.True(await Copies(db, owner).AnyAsync(meal => meal.Comment == "Keep this change"));
    }

    [RequiresDockerFact]
    public async Task RepeatDay_CopySavedToFavorites_ProtectsEntireBatchFromUndoAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        (User owner, RepeatMealDayHttpRequest request) = await SeedAsync(db);
        using HttpClient client = Client(owner);
        RepeatedMealDayHttpResponse receipt = await RepeatAsync(client, request);
        Meal copy = await Copies(db, owner).OrderBy(meal => meal.Date).FirstAsync();
        using HttpResponseMessage saved = await client.PostAsJsonAsync("/api/v1/favorite-meals",
            new AddFavoriteMealHttpRequest(copy.Id.Value, "Saved breakfast"));
        saved.EnsureSuccessStatusCode();
        using HttpResponseMessage response = await client.PostAsJsonAsync(Undo, new UndoRepeatedMealDayHttpRequest(receipt.UndoToken));
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        Assert.Equal(2, await Copies(db, owner).CountAsync());
    }

    [RequiresDockerFact]
    public async Task RepeatDay_StaleOrForeignSourceAndInvalidSecondPortion_NeverCopyFirstMealAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        (User owner, RepeatMealDayHttpRequest request) = await SeedAsync(db);
        (_, RepeatMealDayHttpRequest other) = await SeedAsync(db);
        using HttpClient client = Client(owner);
        RepeatMealDayItemHttpRequest first = request.Items[0];
        RepeatMealDayItemHttpRequest second = request.Items[1];
        await ExpectAsync(client, request with { Items = [first, second with { ExpectedRevision = "stale" }] }, HttpStatusCode.Conflict);
        await ExpectAsync(client, request with { Items = [first, other.Items[1]] }, HttpStatusCode.Conflict);
        await ExpectAsync(client, request with { Items = [first, second with { Servings = 0.26 }] }, HttpStatusCode.BadRequest);
        await ExpectAsync(client, request with { Items = [first, null!] }, HttpStatusCode.BadRequest);
        await ExpectAsync(client, request with { TargetMeals = null! }, HttpStatusCode.BadRequest);
        await ExpectAsync(client, request with { TimeZoneId = "Europe/London" }, HttpStatusCode.Conflict);
        Meal gap = NewMeal(owner, Source.AddHours(7).AddMinutes(30), MealType.Snack, 110);
        db.Add(gap);
        await db.SaveChangesAsync();
        // 02:30 exists on the source day but is skipped on the target day.
        await ExpectAsync(client, request with { Items = [first, new(gap.Id.Value, gap.GetEditRevision(), 1)] }, HttpStatusCode.BadRequest);
        Assert.False(await Copies(db, owner).AnyAsync());
    }

    [RequiresDockerFact]
    public async Task RepeatDay_TargetChanged_RequiresFreshSnapshotAndExplicitDuplicateConfirmationAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        (User owner, RepeatMealDayHttpRequest request) = await SeedAsync(db);
        using HttpClient client = Client(owner);
        RepeatMealDayItemHttpRequest selected = request.Items[0];
        request = request with { Items = [selected] };
        Assert.Equal(1, (await RepeatAsync(client, request)).Count);
        await ExpectAsync(client, request, HttpStatusCode.Conflict);
        Meal existing = await Copies(db, owner).Include(meal => meal.AiSessions).ThenInclude(session => session.Items).SingleAsync();
        request = request with { TargetMeals = [new(existing.Id.Value, existing.GetEditRevision())] };
        await ExpectAsync(client, request, HttpStatusCode.Conflict);
        Assert.Equal(1, (await RepeatAsync(client, request with { Items = [selected with { AllowDuplicate = true }] })).Count);
        Assert.Equal(2, await Copies(db, owner).CountAsync());
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task RepeatDay_ConcurrentRequests_CommitOneBatchAsync(bool sameKey) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        (User owner, RepeatMealDayHttpRequest request) = await SeedAsync(db);
        string key = Guid.NewGuid().ToString("N");
        using HttpClient first = Client(owner, key);
        using HttpClient second = Client(owner, sameKey ? key : Guid.NewGuid().ToString("N"));
        Task<HttpResponseMessage> one = first.PostAsJsonAsync(Repeat, request);
        Task<HttpResponseMessage> two = second.PostAsJsonAsync(Repeat, request);
        using HttpResponseMessage a = await one;
        using HttpResponseMessage b = await two;
        HttpResponseMessage winner = a.IsSuccessStatusCode ? a : b;
        HttpResponseMessage other = a.IsSuccessStatusCode ? b : a;
        Assert.Equal(HttpStatusCode.OK, winner.StatusCode);
        if (sameKey) {
            Assert.True(other.StatusCode is HttpStatusCode.OK or HttpStatusCode.Conflict);
            RepeatedMealDayHttpResponse replay = await RepeatAsync(first, request);
            Assert.Equal(replay, await winner.Content.ReadFromJsonAsync<RepeatedMealDayHttpResponse>());
            if (other.IsSuccessStatusCode) {
                Assert.Equal(replay, await other.Content.ReadFromJsonAsync<RepeatedMealDayHttpResponse>());
            }
        } else {
            Assert.Equal(HttpStatusCode.Conflict, other.StatusCode);
        }
        Assert.Equal(2, await Copies(db, owner).CountAsync());
    }

    private HttpClient Client(User user, string? key = null, WebApplicationFactory<Program>? host = null) {
        HttpClient client = (host ?? factory).CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
        if (key is not null) {
            client.DefaultRequestHeaders.Add("Idempotency-Key", key);
        }
        return client;
    }

    private static IQueryable<Meal> Copies(FoodDiaryDbContext db, User owner) =>
        db.Meals.Where(meal => meal.UserId == owner.Id && meal.Date >= Target);

    private static async Task<(User, RepeatMealDayHttpRequest)> SeedAsync(FoodDiaryDbContext db) {
        var owner = User.Create($"repeat-day-{Guid.NewGuid():N}@example.com", "test");
        owner.SetTimeZone(Zone);
        owner.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        Meal first = NewMeal(owner, Source.AddHours(6).AddMinutes(45), MealType.Breakfast, 200);
        Meal second = NewMeal(owner, Source.AddHours(13).AddMinutes(30), MealType.Lunch, 300);
        db.AddRange(owner, first, second);
        await db.SaveChangesAsync();
        return (owner, new RepeatMealDayHttpRequest(DateOnly.FromDateTime(Source), DateOnly.FromDateTime(Target), Zone,
            [new(first.Id.Value, first.GetEditRevision(), 0.5), new(second.Id.Value, second.GetEditRevision(), 1.5)], []));
    }

    private static Meal NewMeal(User owner, DateTime date, MealType type, double calories) {
        var meal = Meal.Create(owner.Id, date, type, "Source note");
        meal.AddAiSession(imageAssetId: null, AiRecognitionSource.Photo, date, notes: null,
            [new MealAiItemData(type.ToString(), nameLocal: null, 100, "g", calories, 5, 3, 20, 2, 0)]);
        meal.ApplyNutrition(new MealNutritionUpdate(calories, 5, 3, 20, 2, 0, IsAutoCalculated: false, ManualCalories: calories));
        return meal;
    }

    private static async Task<RepeatedMealDayHttpResponse> RepeatAsync(HttpClient client, RepeatMealDayHttpRequest request) {
        using HttpResponseMessage response = await client.PostAsJsonAsync(Repeat, request);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return Assert.IsType<RepeatedMealDayHttpResponse>(await response.Content.ReadFromJsonAsync<RepeatedMealDayHttpResponse>());
    }

    private static async Task ExpectAsync(HttpClient client, RepeatMealDayHttpRequest request, HttpStatusCode status) {
        using HttpResponseMessage response = await client.PostAsJsonAsync(Repeat, request);
        Assert.Equal(status, response.StatusCode);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FailCommit : DbTransactionInterceptor {
        public bool Armed { get; set; }

        public override ValueTask<InterceptionResult> TransactionCommittingAsync(DbTransaction transaction,
            TransactionEventData eventData, InterceptionResult result, CancellationToken cancellationToken = default) {
            if (Armed) {
                Armed = false;
                throw new InvalidOperationException("Simulated failure before the repeat commits.");
            }
            return ValueTask.FromResult(result);
        }
    }
}
