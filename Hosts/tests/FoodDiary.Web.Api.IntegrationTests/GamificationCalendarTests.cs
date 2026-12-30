using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Gamification.Application.Abstractions.Achievements.Common;
using FoodDiary.Modules.Gamification.Domain.Entities.Achievements;
using FoodDiary.Modules.Gamification.Domain.ValueObjects;
using FoodDiary.Modules.Gamification.Contracts.Achievements.Common;
using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class GamificationCalendarTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerFact]
    public async Task NewMilestones_RequirePersistedGrantsAndRemainEarnedAfterReevaluationAsync() {
        var clock = new CalendarClock();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(b => b.ConfigureServices(s => s.AddSingleton<TimeProvider>(clock)));
        await using AsyncServiceScope setup = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = setup.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser("Asia/Tbilisi");
        db.Users.Add(user);
        DateTime now = clock.Now.UtcDateTime;
        for (int index = 0; index < 250; index++) {
            // 30 non-consecutive days, including multiple meals on each.
            db.Meals.Add(Meal.Create(user.Id, now.AddDays(-2 * (index % 30)).AddMinutes(-index)));
        }
        for (int day = 0; day < 7; day++) {
            db.HydrationEntries.Add(HydrationEntry.Create(user.Id, now.AddDays(-2 * day), 150));
        }
        var recipe = Recipe.Create(user.Id, "Soup", 2);
        db.Recipes.Add(recipe);
        await db.SaveChangesAsync();
        using HttpClient client = host.CreateClient();
        Authenticate(client, user);
        string[] keys = ["meals_1", "meals_250", "diary_days_7", "diary_days_30", "water_days_7", "recipes_1"];
        JsonElement[] pending = await GetBadgesAsync();
        Assert.Equal(keys.Length, pending.Length);
        Assert.All(pending, badge => {
            Assert.False(badge.GetProperty("isEarned").GetBoolean());
            Assert.Equal(badge.GetProperty("threshold").GetInt32(), badge.GetProperty("progress").GetInt32());
            Assert.False(string.IsNullOrWhiteSpace(badge.GetProperty("metric").GetString()));
        });
        await ReevaluateAsync();
        db.Recipes.Remove(recipe);
        await db.SaveChangesAsync();
        clock.Now = clock.Now.AddDays(2);
        await ReevaluateAsync();
        JsonElement[] earned = await GetBadgesAsync();
        Assert.Equal(keys.Length, earned.Length);
        Assert.All(earned, badge => {
            Assert.True(badge.GetProperty("isEarned").GetBoolean());
            Assert.Equal(now, badge.GetProperty("earnedAtUtc").GetDateTime());
        });

        async Task<JsonElement[]> GetBadgesAsync() {
            JsonElement result = await client.GetFromJsonAsync<JsonElement>("/api/v1/gamification?timeZoneId=UTC");
            return [.. result.GetProperty("badges").EnumerateArray()
                .Where(item => keys.Contains(item.GetProperty("key").GetString(), StringComparer.Ordinal))];
        }

        async Task ReevaluateAsync() {
            await using AsyncServiceScope worker = host.Services.CreateAsyncScope();
            await worker.ServiceProvider.GetRequiredService<IAchievementEvaluationOutbox>().EnqueueAsync(user.Id);
            await worker.ServiceProvider.GetRequiredService<IAchievementEvaluationOutboxProcessor>().ProcessDueAsync(50);
        }
    }

    [RequiresDockerFact]
    public async Task NoZoneAndUtc_IncludeTheLastMealButExcludeNextMidnightAsync() {
        var clock = new CalendarClock();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(b => b.ConfigureServices(s => s.AddSingleton<TimeProvider>(clock)));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser("UTC");
        user.UpdateGoals(dailyCalorieTarget: 2000);
        DateTime next = clock.Now.UtcDateTime.Date.AddDays(1);
        db.Users.Add(user);
        foreach (DateTime instant in new[] { next.AddMicroseconds(-1), next }) {
            var meal = Meal.Create(user.Id, instant);
            meal.ApplyNutrition(new MealNutritionUpdate(2000, 80, 60, 240, 30, 0, IsAutoCalculated: false));
            db.Meals.Add(meal);
        }
        await db.SaveChangesAsync();

        using HttpClient client = host.CreateClient();
        Authenticate(client, user);
        foreach (string path in new[] { "/api/v1/gamification", "/api/v1/gamification?timeZoneId=UTC" }) {
            JsonElement result = await client.GetFromJsonAsync<JsonElement>(path);
            Assert.Multiple(
                () => Assert.Equal(1, result.GetProperty("currentStreak").GetInt32()),
                () => Assert.Equal(1, result.GetProperty("weeklyGoalProgress").GetProperty("metDays").GetInt32()));
        }
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task PreloggedMeals_EvaluateCurrentDatesAtLocalDayStartAcrossDstAsync(bool deleteThirdDay) {
        var clock = new CalendarClock();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(b => b.ConfigureServices(s => s.AddSingleton<TimeProvider>(clock)));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser("Europe/Berlin");
        var source = Meal.Create(user.Id, clock.Now.UtcDateTime);
        source.AddAiSession(imageAssetId: null, AiRecognitionSource.Photo, source.Date, notes: null,
            [new MealAiItemData("Toast", nameLocal: null, 100, "g", 120, 5, 3, 20, 2, 0)]);
        source.ApplyNutrition(new MealNutritionUpdate(120, 5, 3, 20, 2, 0, IsAutoCalculated: false, ManualCalories: 120));
        string key = deleteThirdDay ? "calendar_deleted_3" : "calendar_streak_3";
        var definition = AchievementDefinition.CreateWithTarget(key, "habits", AchievementTarget.StreakDays(3),
            "Three days", "Three days", "Calendar test", "Calendar test", "trophy", 1);
        db.AddRange(user, source, definition);
        await db.SaveChangesAsync();

        using HttpClient client = host.CreateClient();
        Authenticate(client, user);
        var firstBoundary = new DateTimeOffset(2027, 3, 27, 23, 0, 0, TimeSpan.Zero);
        var secondBoundary = new DateTimeOffset(2027, 3, 28, 22, 0, 0, TimeSpan.Zero);
        IQueryable<UserAchievement> awards = db.UserAchievements.AsNoTracking()
            .Where(award => award.UserId == user.Id && award.AchievementKey == key);

        // A new write must run immediately even while an evaluation for a future day is pending.
        Guid thirdDay = await RepeatAsync(source.Date.AddDays(2));
        Assert.Equal(1, await ProcessAsync());
        Assert.Equal(secondBoundary.UtcDateTime, await NextDueAsync());
        _ = await RepeatAsync(source.Date.AddDays(1));
        Assert.Equal(1, await ProcessAsync());
        Assert.Equal(firstBoundary.UtcDateTime, await NextDueAsync());
        Assert.False(await awards.AnyAsync());

        clock.Now = firstBoundary.AddSeconds(-1);
        Assert.Equal(0, await ProcessAsync());
        clock.Now = firstBoundary;
        Assert.Equal(1, await ProcessAsync());
        Assert.Equal(secondBoundary.UtcDateTime, await NextDueAsync());
        Assert.False(await awards.AnyAsync());

        if (deleteThirdDay) {
            using HttpResponseMessage removed = await client.DeleteAsync(await EditorRoute.ForCurrentAsync(client, $"/api/v1/meals/{thirdDay}"));
            removed.EnsureSuccessStatusCode();
        }
        clock.Now = secondBoundary.AddSeconds(-1);
        Assert.Equal(0, await ProcessAsync());
        clock.Now = secondBoundary;
        Assert.Equal(1, await ProcessAsync());
        Assert.Null(await NextDueAsync());
        Assert.Equal(0, await ProcessAsync());
        if (deleteThirdDay) {
            Assert.False(await awards.AnyAsync());
        } else {
            UserAchievement award = await awards.SingleAsync();
            Assert.Multiple(
                () => Assert.Equal(3, award.EarnedValue),
                () => Assert.Equal(secondBoundary.UtcDateTime, award.EarnedAtUtc));
        }

        async Task<Guid> RepeatAsync(DateTime target) {
            using var request = new HttpRequestMessage(HttpMethod.Post, $"/api/v1/meals/{source.Id.Value}/repeat") {
                Content = JsonContent.Create(new RepeatMealHttpRequest(target)),
            };
            request.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString("D"));
            using HttpResponseMessage response = await client.SendAsync(request);
            response.EnsureSuccessStatusCode();
            JsonElement body = await response.Content.ReadFromJsonAsync<JsonElement>();
            return body.GetProperty("id").GetGuid();
        }

        async Task<int> ProcessAsync() {
            await using AsyncServiceScope worker = host.Services.CreateAsyncScope();
            return await worker.ServiceProvider.GetRequiredService<IAchievementEvaluationOutboxProcessor>().ProcessDueAsync(50);
        }

        Task<DateTime?> NextDueAsync() =>
            db.AchievementEvaluationOutbox.AsNoTracking()
                .Where(message => message.UserId == user.Id && message.ProcessedOnUtc == null)
                .Select(message => (DateTime?)message.NextAttemptOnUtc).SingleOrDefaultAsync();
    }

    private static User CreateUser(string zone) {
        var user = User.Create($"calendar-{Guid.NewGuid():N}@example.test", "hash");
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        user.SetTimeZone(zone);
        return user;
    }

    private static void Authenticate(HttpClient client, User user) {
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
    }

    [ExcludeFromCodeCoverage]
    private sealed class CalendarClock : TimeProvider {
        public DateTimeOffset Now { get; set; } = new(2027, 3, 27, 9, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }
}
