using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Responses;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class RepeatMealSelectionApiTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    private const string Zone = "America/New_York";
    private static readonly DateTime SourceUtc = new(2026, 3, 8, 16, 0, 0, DateTimeKind.Utc);

    [RequiresDockerFact]
    [WriteGuarantee("FoodDiary.Modules.Meals.Application.Commands.RepeatMealSelection.RepeatMealSelectionCommand")]
    public async Task ConcurrentSelectionsCommitOnceReplayAndUndoOnlyTheCopyAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        (User user, Meal source) = await SeedAsync(db);
        string url = $"/api/v1/meals/{source.Id.Value}/repeat-selection";
        Guid rice = Assert.Single(source.AiSessions).Items.Single(i => i.NameEn is "Rice").Id.Value;
        var request = new RepeatMealSelectionHttpRequest(SourceUtc.AddDays(1), "Dinner", source.GetEditRevision(),
            Items: [new(rice, 150)], TimeZoneId: Zone);
        using HttpClient first = Client(user);
        using HttpClient second = Client(user);
        Task<HttpResponseMessage> left = first.PostAsJsonAsync(url, request);
        Task<HttpResponseMessage> right = second.PostAsJsonAsync(url, request);
        await Task.WhenAll(left, right);
        using HttpResponseMessage a = await left;
        using HttpResponseMessage b = await right;
        HttpResponseMessage winner = a.IsSuccessStatusCode ? a : b;
        HttpResponseMessage loser = a.IsSuccessStatusCode ? b : a;
        Assert.Equal(HttpStatusCode.OK, winner.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, loser.StatusCode);
        Assert.Equal("Meal.Duplicate", (await loser.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        RepeatedMealDayHttpResponse receipt = Assert.IsType<RepeatedMealDayHttpResponse>(
            await winner.Content.ReadFromJsonAsync<RepeatedMealDayHttpResponse>());
        using HttpResponseMessage replay = await (a.IsSuccessStatusCode ? first : second).PostAsJsonAsync(url, request);
        Assert.Equal(receipt, await replay.Content.ReadFromJsonAsync<RepeatedMealDayHttpResponse>());

        Meal copy = await db.Meals.AsNoTracking().Include(m => m.AiSessions).ThenInclude(s => s.Items)
            .SingleAsync(m => m.UserId == user.Id && m.Id != source.Id);
        MealAiItem selected = Assert.Single(Assert.Single(copy.AiSessions).Items);
        Assert.Multiple(
            () => Assert.Equal(1, receipt.Count),
            () => Assert.Equal(request.TargetDate, copy.Date),
            () => Assert.Equal(MealType.Dinner, copy.MealType),
            () => Assert.Equal("Rice", selected.NameEn),
            () => Assert.Equal(150, selected.Amount),
            () => Assert.Equal(300, copy.TotalCalories),
            () => Assert.Null(copy.Comment));

        using HttpClient owner = Client(user);
        using HttpResponseMessage undo = await owner.PostAsJsonAsync("/api/v1/meals/repeat-day/undo",
            new UndoRepeatedMealDayHttpRequest(receipt.UndoToken));
        Assert.Equal(HttpStatusCode.OK, undo.StatusCode);
        Meal untouched = await db.Meals.AsNoTracking().Include(m => m.AiSessions).ThenInclude(s => s.Items)
            .SingleAsync(m => m.UserId == user.Id);
        Assert.Equal(source.GetEditRevision(), untouched.GetEditRevision());
    }

    [RequiresDockerFact]
    public async Task SameLocalDayChecksOwnerVersionAndDuplicateBeforeExplicitConfirmationAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        (User user, Meal source) = await SeedAsync(db);
        (User other, _) = await SeedAsync(db);
        string url = $"/api/v1/meals/{source.Id.Value}/repeat-selection";
        // UTC has crossed midnight, but the target is still 23:00 in the profile calendar.
        var request = new RepeatMealSelectionHttpRequest(SourceUtc.AddHours(11), "Lunch", source.GetEditRevision());
        using HttpClient stranger = Client(other);
        using HttpResponseMessage foreign = await stranger.PostAsJsonAsync(url, request);
        Assert.Equal(HttpStatusCode.NotFound, foreign.StatusCode);
        using HttpClient client = Client(user);
        using HttpResponseMessage stale = await client.PostAsJsonAsync(url, request with { ExpectedRevision = "old", AllowDuplicate = true });
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        using HttpClient preview = Client(user);
        using HttpResponseMessage conflict = await preview.PostAsJsonAsync(url, request);
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        Assert.Equal("Meal.Duplicate", (await conflict.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        Assert.Equal(1, await db.Meals.CountAsync(m => m.UserId == user.Id));
        using HttpClient confirm = Client(user);
        using HttpResponseMessage success = await confirm.PostAsJsonAsync(url, request with { AllowDuplicate = true });
        Assert.Equal(HttpStatusCode.OK, success.StatusCode);
        Assert.Equal(2, await db.Meals.CountAsync(m => m.UserId == user.Id));
    }

    private HttpClient Client(User user) {
        HttpClient client = factory.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
        client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString("N"));
        return client;
    }

    private static async Task<(User Owner, Meal Source)> SeedAsync(FoodDiaryDbContext db) {
        var owner = User.Create($"repeat-selection-{Guid.NewGuid():N}@example.com", "test");
        owner.SetTimeZone(Zone);
        owner.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        var source = Meal.Create(owner.Id, SourceUtc, MealType.Lunch, "Source note");
        source.AddAiSession(imageAssetId: null, AiRecognitionSource.Photo, SourceUtc, notes: null, [
            new MealAiItemData("Rice", nameLocal: null, 100, "g", 200, 4, 0, 40, 2, 0),
            new MealAiItemData("Soup", nameLocal: null, 250, "ml", 100, 5, 3, 20, 1, 0),
        ]);
        source.ApplyNutrition(new MealNutritionUpdate(300, 9, 3, 60, 3, 0, IsAutoCalculated: true));
        db.AddRange(owner, source);
        await db.SaveChangesAsync();
        return (owner, source);
    }
}
