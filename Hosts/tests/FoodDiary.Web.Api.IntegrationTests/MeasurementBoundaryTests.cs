using System.Globalization;
using System.Reflection;
using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Users.Contracts.Commands.ActivatePendingBodyGoals;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WeightEntries.Requests;
using FoodDiary.Modules.Exercises.Presentation.Requests;
using FoodDiary.Modules.Hydration.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Presentation.Api.Policies;
using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class MeasurementBoundaryTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [Theory]
    [InlineData(typeof(CreateWeightEntryHttpRequest))]
    [InlineData(typeof(CreateHydrationEntryHttpRequest))]
    [InlineData(typeof(CreateExerciseEntryHttpRequest))]
    [InlineData(typeof(CreateMealHttpRequest))]
    public void RequiredDates_UseTheJsonPropertyAndRecordConstructorValidation(Type example) {
        Type[] requests = [.. example.Assembly.GetExportedTypes()
            .Where(type => type.Name.EndsWith("HttpRequest", StringComparison.Ordinal))
            .Where(type => type.GetProperties().Any(property => property.PropertyType == typeof(DateTime)))];
        Assert.NotEmpty(requests);
        foreach (Type request in requests) {
            foreach (PropertyInfo property in request.GetProperties().Where(item => item.PropertyType == typeof(DateTime))) {
                string jsonName = JsonNamingPolicy.CamelCase.ConvertName(property.Name);
                Assert.True(JsonSerializerOptions.Web.GetTypeInfo(request).Properties.Single(item =>
                    string.Equals(item.Name, jsonName, StringComparison.Ordinal)).IsRequired, $"{request.Name}.{property.Name}");
                Assert.Throws<JsonException>(() => JsonSerializer.Deserialize("{}", request, JsonSerializerOptions.Web));
                ParameterInfo? parameter = request.GetConstructors().SelectMany(constructor => constructor.GetParameters())
                    .FirstOrDefault(item => string.Equals(item.Name, property.Name, StringComparison.OrdinalIgnoreCase));
                RecordedDateAttribute? validation = parameter?.GetCustomAttribute<RecordedDateAttribute>() ?? property.GetCustomAttribute<RecordedDateAttribute>();
                Assert.NotNull(validation);
                Assert.False(validation.IsValid(DateTime.MinValue));
                Assert.True(validation.IsValid(new DateTime(2028, 2, 29, 0, 0, 0, DateTimeKind.Utc)));
            }
        }
    }

    [RequiresDockerFact]
    public async Task MissingOrMinimumDate_DoesNotCreateAnyDiaryRecordsAsync() {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser();
        var food = Product.Create(user.Id, "Sample", MeasurementUnit.G, 100, 100, 45, 1, 1, 8, 0, 0);
        db.Users.Add(user);
        db.Products.Add(food);
        await db.SaveChangesAsync();
        using HttpClient client = AuthenticatedClient(factory, user);
        (string Route, string DateField, object Body)[] cases = [
            ("hydrations", "timestampUtc", new { amountMl = 220 }),
            ("exercises", "date", new { exerciseType = "Walking", durationMinutes = 35, caloriesBurned = 80 }),
            ("meals", "date", new { mealType = "Breakfast", items = new[] { new { productId = food.Id.Value, amount = 100 } }, isNutritionAutoCalculated = true }),
            ("weight-entries", "date", new { weightKg = 72 }),
            ("waist-entries", "date", new { circumferenceCm = 72 }),
        ];

        foreach ((string route, string dateField, object body) in cases) {
            Dictionary<string, JsonElement> payload = JsonSerializer.SerializeToElement(body).Deserialize<Dictionary<string, JsonElement>>()!;
            using HttpResponseMessage missing = await PostAsync(client, $"/api/v1/{route}", payload);
            Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
            payload[dateField] = JsonSerializer.SerializeToElement("0001-01-01T00:00:00Z");
            using HttpResponseMessage minimum = await PostAsync(client, $"/api/v1/{route}", payload);
            Assert.Equal(HttpStatusCode.BadRequest, minimum.StatusCode);
        }

        Assert.False(await db.HydrationEntries.AnyAsync(entry => entry.UserId == user.Id));
        Assert.False(await db.ExerciseEntries.AnyAsync(entry => entry.UserId == user.Id));
        Assert.False(await db.Meals.AnyAsync(entry => entry.UserId == user.Id));
        Assert.False(await db.WeightEntries.AnyAsync(entry => entry.UserId == user.Id));
        Assert.False(await db.WaistEntries.AnyAsync(entry => entry.UserId == user.Id));
    }

    [RequiresDockerTheory]
    [InlineData("weight", "weightKg")]
    [InlineData("waist", "circumferenceCm")]
    public async Task StaleEditOrDelete_AndInvalidDate_PreserveTheNewMeasurementAsync(string metric, string field) {
        await using AsyncServiceScope scope = factory.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser();
        db.Users.Add(user);
        await db.SaveChangesAsync();
        using HttpClient client = AuthenticatedClient(factory, user);
        string route = $"/api/v1/{metric}-entries";
        DateTime today = DateTime.UtcNow.Date;
        using HttpResponseMessage create = await PostAsync(client, route, Measurement(field, today, 72));
        Assert.Equal(HttpStatusCode.Created, create.StatusCode);
        JsonElement initial = await create.Content.ReadFromJsonAsync<JsonElement>();
        JsonElement loaded = await client.GetFromJsonAsync<JsonElement>($"{route}/latest");
        string? revision = loaded.GetProperty("revision").GetString();
        Assert.False(string.IsNullOrWhiteSpace(revision));
        Assert.Equal(initial.GetProperty("revision").GetString(), revision);
        string entry = $"{route}/{initial.GetProperty("id").GetGuid()}";
        string original = $"{entry}?expectedRevision={revision}";
        using HttpResponseMessage missing = await client.PutAsJsonAsync(entry, Measurement(field, today, 77));
        using HttpResponseMessage unguardedDelete = await client.DeleteAsync(entry);
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, unguardedDelete.StatusCode);
        using HttpResponseMessage corrected = await client.PutAsJsonAsync(original, Measurement(field, today, 77));
        Assert.Equal(HttpStatusCode.OK, corrected.StatusCode);
        JsonElement saved = await corrected.Content.ReadFromJsonAsync<JsonElement>();
        string? currentRevision = saved.GetProperty("revision").GetString();
        Assert.NotEqual(revision, currentRevision, StringComparer.Ordinal);

        using HttpResponseMessage moved = await client.PutAsJsonAsync(original, Measurement(field, today.AddDays(-1), 72));
        using HttpResponseMessage deleted = await client.DeleteAsync(original);
        string current = $"{entry}?expectedRevision={currentRevision}";
        using HttpResponseMessage noDate = await client.PutAsJsonAsync(current, new Dictionary<string, int>(StringComparer.Ordinal) { [field] = 77 });
        using HttpResponseMessage minimum = await client.PutAsJsonAsync(current, Measurement(field, DateTime.MinValue, 77));
        JsonElement remaining = await client.GetFromJsonAsync<JsonElement>($"{route}/latest");
        Assert.Multiple(
            () => Assert.Equal(HttpStatusCode.Conflict, moved.StatusCode),
            () => Assert.Equal(HttpStatusCode.Conflict, deleted.StatusCode),
            () => Assert.Equal(HttpStatusCode.BadRequest, noDate.StatusCode),
            () => Assert.Equal(HttpStatusCode.BadRequest, minimum.StatusCode),
            () => Assert.Equal(today, remaining.GetProperty("date").GetDateTime().Date),
            () => Assert.Equal(77, remaining.GetProperty(field).GetDouble()),
            () => Assert.Equal(currentRevision, remaining.GetProperty("revision").GetString()));
        using HttpResponseMessage freshDelete = await client.DeleteAsync(current);
        Assert.Equal(HttpStatusCode.NoContent, freshDelete.StatusCode);
    }

    [RequiresDockerTheory]
    [InlineData("weight", "weightKg", "desiredWeightKg", "startWeightKg")]
    [InlineData("waist", "circumferenceCm", "desiredWaistCm", "startWaistCm")]
    public async Task CurrentMeasurementAndGoal_RespectTheOwnersCalendarAsync(
        string metric, string field, string targetField, string startField) {
        var clock = new CalendarClock();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(b => b.ConfigureServices(s => s.AddSingleton<TimeProvider>(clock)));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser();
        user.SetTimeZone("Asia/Kathmandu");
        db.Users.Add(user);
        await db.SaveChangesAsync();
        using HttpClient client = AuthenticatedClient(host, user);
        string route = $"/api/v1/{metric}-entries";
        string goal = $"/api/v1/users/desired-{metric}";
        var target = new Dictionary<string, int>(StringComparer.Ordinal) { [targetField] = 70 };
        DateTime today = clock.Now.UtcDateTime.Date;
        using HttpResponseMessage future = await PostAsync(client, route, Measurement(field, today.AddDays(1), 99));
        Assert.Equal(HttpStatusCode.Created, future.StatusCode);
        using HttpResponseMessage noCurrent = await client.GetAsync($"{route}/latest");
        Assert.Equal(HttpStatusCode.NoContent, noCurrent.StatusCode);

        using HttpResponseMessage pending = await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, goal), target);
        Assert.Equal(HttpStatusCode.OK, pending.StatusCode);
        using HttpResponseMessage later = await PostAsync(client, route, Measurement(field, today.AddDays(2), 111));
        Assert.Equal(HttpStatusCode.Created, later.StatusCode);
        if (string.Equals(metric, "weight", StringComparison.Ordinal)) {
            Assert.False(await db.WeightGoals.AnyAsync(item => item.UserId == user.Id));
        } else {
            Assert.False(await db.WaistGoals.AnyAsync(item => item.UserId == user.Id));
        }

        using HttpResponseMessage present = await PostAsync(client, route, Measurement(field, today, 77));
        Assert.Equal(HttpStatusCode.Created, present.StatusCode);
        JsonElement firstGoal = await client.GetFromJsonAsync<JsonElement>(goal);
        Assert.Equal(77, firstGoal.GetProperty(startField).GetDouble());
        target[targetField] = 69;
        using HttpResponseMessage changed = await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, goal), target);
        Assert.Equal(HttpStatusCode.OK, changed.StatusCode);
        JsonElement newGoal = await changed.Content.ReadFromJsonAsync<JsonElement>();
        JsonElement page = await client.GetFromJsonAsync<JsonElement>(
            $"{route}/page-summary?dateFrom=2027-03-25&dateTo=2027-03-26&quantizationDays=1&entriesLimit=1");
        Assert.Multiple(
            () => Assert.Equal(77, newGoal.GetProperty(startField).GetDouble()),
            () => Assert.Equal(77, page.GetProperty("latest").GetProperty(field).GetDouble()),
            () => Assert.Equal(111, page.GetProperty("entries")[0].GetProperty(field).GetDouble()));

        clock.Now = clock.Now.AddSeconds(1);
        JsonElement next = await client.GetFromJsonAsync<JsonElement>($"{route}/latest");
        Assert.Equal(99, next.GetProperty(field).GetDouble());
    }

    [RequiresDockerTheory]
    [WriteGuarantee("FoodDiary.Modules.Users.Contracts.Commands.ActivatePendingBodyGoals.ActivatePendingBodyGoalsCommand")]
    [InlineData("weight", "weightKg", "desiredWeightKg", "startWeightKg")]
    [InlineData("waist", "circumferenceCm", "desiredWaistCm", "startWaistCm")]
    public async Task PendingGoal_ActivatesOnceAfterLocalMidnightEvenAfterDowntimeAsync(
        string metric, string field, string targetField, string startField) {
        var clock = new CalendarClock();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(b => b.ConfigureServices(s => s.AddSingleton<TimeProvider>(clock)));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser();
        user.SetTimeZone("Asia/Kathmandu");
        db.Users.Add(user);
        await db.SaveChangesAsync();
        using HttpClient client = AuthenticatedClient(host, user);
        string route = $"/api/v1/{metric}-entries";
        string goal = $"/api/v1/users/desired-{metric}";
        DateTime today = clock.Now.UtcDateTime.Date;
        using HttpResponseMessage forecast = await PostAsync(client, route, Measurement(field, today.AddDays(1), 81));
        Assert.Equal(HttpStatusCode.Created, forecast.StatusCode);
        using HttpResponseMessage pending = await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, goal), new Dictionary<string, int>(StringComparer.Ordinal) { [targetField] = 70 });
        Assert.Equal(HttpStatusCode.OK, pending.StatusCode);
        IPendingBodyGoalReader reader = scope.ServiceProvider.GetRequiredService<IPendingBodyGoalReader>();
        Assert.False(await reader.GetDueUserIdsAsync(clock.Now.UtcDateTime).ContainsAsync(user.Id.Value));
        Assert.False(await ActivateAsync(host, user));
        clock.Now = clock.Now.AddSeconds(1);
        Assert.True(await reader.GetDueUserIdsAsync(clock.Now.UtcDateTime).ContainsAsync(user.Id.Value));

        clock.Now = clock.Now.AddDays(30);
        Assert.True(await reader.GetDueUserIdsAsync(clock.Now.UtcDateTime).ContainsAsync(user.Id.Value));
        Assert.True(await ActivateAsync(host, user));
        Assert.False(await ActivateAsync(host, user));
        Assert.False(await reader.GetDueUserIdsAsync(clock.Now.UtcDateTime).ContainsAsync(user.Id.Value));
        JsonElement active = await client.GetFromJsonAsync<JsonElement>(goal);
        JsonElement page = await client.GetFromJsonAsync<JsonElement>($"{route}/page-summary?dateFrom=2027-03-25&dateTo=2027-04-26&quantizationDays=1");
        Assert.Equal(81, active.GetProperty(startField).GetDouble());
        JsonElement history = Assert.Single(page.GetProperty("goalHistory").EnumerateArray());
        Assert.Equal(81, history.GetProperty(startField).GetDouble());
    }

    [RequiresDockerTheory]
    [InlineData("weight", "weightKg", "desiredWeightKg", "startWeightKg", false)]
    [InlineData("weight", "weightKg", "desiredWeightKg", "startWeightKg", true)]
    [InlineData("waist", "circumferenceCm", "desiredWaistCm", "startWaistCm", false)]
    [InlineData("waist", "circumferenceCm", "desiredWaistCm", "startWaistCm", true)]
    public async Task PendingGoal_WithBackdatedWrite_UsesLatestMeasurementIncludingTheStagedRowAsync(
        string metric, string field, string targetField, string startField, bool moveExisting) {
        var clock = new CalendarClock();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(b => b.ConfigureServices(s => s.AddSingleton<TimeProvider>(clock)));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        User user = CreateUser();
        user.SetTimeZone("Asia/Kathmandu");
        db.Users.Add(user);
        await db.SaveChangesAsync();
        using HttpClient client = AuthenticatedClient(host, user);
        string route = $"/api/v1/{metric}-entries";
        string goal = $"/api/v1/users/desired-{metric}";
        DateTime today = clock.Now.UtcDateTime.Date;
        using HttpResponseMessage forecast = await PostAsync(client, route, Measurement(field, today.AddDays(1), 81));
        Assert.Equal(HttpStatusCode.Created, forecast.StatusCode);
        JsonElement row = await forecast.Content.ReadFromJsonAsync<JsonElement>();
        using HttpResponseMessage pending = await client.PutAsJsonAsync(await EditorRoute.ForCurrentAsync(client, goal), new Dictionary<string, int>(StringComparer.Ordinal) { [targetField] = 70 });
        Assert.Equal(HttpStatusCode.OK, pending.StatusCode);
        clock.Now = clock.Now.AddSeconds(1);

        string update = $"{route}/{row.GetProperty("id").GetGuid()}?expectedRevision={row.GetProperty("revision").GetString()}";
        Dictionary<string, object> backdated = Measurement(field, today.AddDays(-1), 120);
        using HttpResponseMessage write = moveExisting
            ? await client.PutAsJsonAsync(update, backdated)
            : await PostAsync(client, route, backdated);
        Assert.Equal(moveExisting ? HttpStatusCode.OK : HttpStatusCode.Created, write.StatusCode);
        JsonElement active = await client.GetFromJsonAsync<JsonElement>(goal);
        JsonElement latest = await client.GetFromJsonAsync<JsonElement>($"{route}/latest");
        Assert.Equal(moveExisting ? 120 : 81, active.GetProperty(startField).GetDouble());
        Assert.Equal(latest.GetProperty(field).GetDouble(), active.GetProperty(startField).GetDouble());
        Assert.False(await ActivateAsync(host, user));
    }

    [RequiresDockerTheory]
    [InlineData("America/Los_Angeles", 1, 80, 78, -0.6, 2660)]
    [InlineData("Pacific/Kiritimati", 15, 78, 80, 0.6, 1340)]
    public async Task StandaloneTdee_UsesTheSameLocalDayAndSparseTrendAsDashboardAsync(
        string zoneId, int utcHour, int first, int last, double trend, double expectedTdee) {
        var clock = new CalendarClock { Now = new DateTimeOffset(2027, 2, 18, utcHour, 0, 0, TimeSpan.Zero) };
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(b => b.ConfigureServices(s => s.AddSingleton<TimeProvider>(clock)));
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var zone = TimeZoneInfo.FindSystemTimeZoneById(zoneId);
        DateTime today = TimeZoneInfo.ConvertTime(clock.Now, zone).Date;
        User user = CreateUser();
        user.SetTimeZone(zoneId);
        user.UpdatePersonalInfo(birthDate: new DateTime(1990, 1, 1, 0, 0, 0, DateTimeKind.Utc), gender: "M", height: 180);
        user.UpdateActivity(ActivityLevel.Moderate);
        db.Users.Add(user);
        for (int i = 0; i <= 21; i++) {
            DateTime instant = TimeZoneInfo.ConvertTimeToUtc(today.AddDays(1 - i).AddMinutes(-1), zone);
            var meal = Meal.Create(user.Id, i == 0 ? instant.AddMinutes(1) : instant);
            meal.ApplyNutrition(new MealNutritionUpdate(2000, 80, 60, 240, 30, 0, IsAutoCalculated: false, ManualCalories: 2000));
            db.Meals.Add(meal);
        }
        await db.SaveChangesAsync();
        using HttpClient client = AuthenticatedClient(host, user);
        foreach ((int offset, int value) in new[] { (-21, first), (-14, 79), (0, last), (1, 99) }) {
            using HttpResponseMessage created = await PostAsync(client, "/api/v1/weight-entries", Measurement("weightKg", today.AddDays(offset), value));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        }

        JsonElement tdee = await client.GetFromJsonAsync<JsonElement>("/api/v1/tdee");
        string date = today.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        JsonElement dashboard = await client.GetFromJsonAsync<JsonElement>(
            $"/api/v1/dashboard?date={date}&timeZoneId={Uri.EscapeDataString(zoneId)}&locale=en&trendDays=30");
        JsonElement section = dashboard.GetProperty("tdeeInsight");
        JsonElement latest = await client.GetFromJsonAsync<JsonElement>("/api/v1/weight-entries/latest");
        Assert.Multiple(
            () => Assert.Equal(last, latest.GetProperty("weightKg").GetDouble()),
            () => Assert.Equal(21, tdee.GetProperty("dataDaysUsed").GetInt32()),
            () => Assert.Equal(trend, tdee.GetProperty("weightTrendPerWeek").GetDouble()),
            () => Assert.Equal(expectedTdee, tdee.GetProperty("adaptiveTdee").GetDouble()),
            () => Assert.Equal(section.GetProperty("bmr").GetDouble(), tdee.GetProperty("bmr").GetDouble()),
            () => Assert.Equal(section.GetProperty("estimatedTdee").GetDouble(), tdee.GetProperty("estimatedTdee").GetDouble()),
            () => Assert.Equal(section.GetProperty("adaptiveTdee").GetDouble(), tdee.GetProperty("adaptiveTdee").GetDouble()));
    }

    private static async Task<bool> ActivateAsync(WebApplicationFactory<Program> host, User user) {
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
        return await sender.Send(new ActivatePendingBodyGoalsCommand(user.Id.Value), CancellationToken.None);
    }

    private static Dictionary<string, object> Measurement(string field, DateTime date, int value) =>
        new(StringComparer.Ordinal) { ["date"] = date, [field] = value };

    private static async Task<HttpResponseMessage> PostAsync(HttpClient client, string route, object body) {
        using var request = new HttpRequestMessage(HttpMethod.Post, route) { Content = JsonContent.Create(body) };
        request.Headers.Add("Idempotency-Key", Guid.NewGuid().ToString("N"));
        return await client.SendAsync(request);
    }

    private static User CreateUser() {
        var user = User.Create($"measurement-{Guid.NewGuid():N}@example.test", "hash");
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        return user;
    }

    private static HttpClient AuthenticatedClient(WebApplicationFactory<Program> host, User user) {
        HttpClient client = host.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
        return client;
    }

    [ExcludeFromCodeCoverage]
    private sealed class CalendarClock : TimeProvider {
        public DateTimeOffset Now { get; set; } = new(2027, 3, 26, 18, 14, 59, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Now;
    }
}
