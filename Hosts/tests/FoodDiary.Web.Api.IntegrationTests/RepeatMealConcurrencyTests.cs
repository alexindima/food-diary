using System.Data.Common;
using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Presentation.Requests;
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
public sealed class RepeatMealConcurrencyTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Repeat_EditBetweenReads_DiscardsMixedCopyAndAllowsRetryAsync(bool withKey) {
        var race = new EditAfterMealRead();
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder =>
            builder.ConfigureServices(services =>
                services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(race))));
        await using AsyncServiceScope writer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext db = writer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var user = User.Create($"repeat-{Guid.NewGuid():N}@example.com", "test");
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        var source = Meal.Create(user.Id, new DateTime(2026, 3, 26, 12, 0, 0, DateTimeKind.Utc));
        SetContents(source, "Toast", 120);
        db.AddRange(user, source);
        await db.SaveChangesAsync();

        using HttpClient client = host.CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        client.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, user.Id.Value.ToString());
        if (withKey) {
            client.DefaultRequestHeaders.Add("Idempotency-Key", Guid.NewGuid().ToString("N"));
        }
        string route = $"/api/v1/meals/{source.Id.Value}/repeat";
        var request = new RepeatMealHttpRequest(source.Date.AddDays(1));
        race.Edit = async token => {
            SetContents(source, "Pasta", 430);
            await db.SaveChangesAsync(token);
        };
        using HttpResponseMessage conflict = await client.PostAsJsonAsync(route, request);
        Assert.Null(race.Edit);
        Assert.Equal(HttpStatusCode.Conflict, conflict.StatusCode);
        JsonElement error = await conflict.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Concurrency.Conflict", error.GetProperty("error").GetString());
        Assert.False(await db.Meals.AnyAsync(m => m.UserId == user.Id && m.Date == request.TargetDate));

        Guid created = await RepeatAsync(client, route, request);
        if (withKey) {
            SetContents(source, "Soup", 250);
            await db.SaveChangesAsync();
            Assert.Equal(created, await RepeatAsync(client, route, request));
        }

        Meal copy = await db.Meals.AsNoTracking().Include(m => m.AiSessions).ThenInclude(s => s.Items)
            .SingleAsync(m => m.UserId == user.Id && m.Date == request.TargetDate);
        Assert.Equal(created, copy.Id.Value);
        Assert.Equal("Pasta", copy.Comment);
        Assert.Equal(430, copy.ManualCalories);
        Assert.Equal("Pasta", Assert.Single(Assert.Single(copy.AiSessions).Items).NameEn);
    }

    private static void SetContents(Meal meal, string food, double calories) {
        meal.UpdateComment(food);
        meal.ClearAiSessions();
        meal.AddAiSession(imageAssetId: null, AiRecognitionSource.Photo, meal.Date, notes: null,
            [new MealAiItemData(food, nameLocal: null, 100, "g", calories, 5, 3, 20, 2, 0)]);
        meal.ApplyNutrition(new MealNutritionUpdate(calories, 5, 3, 20, 2, 0, IsAutoCalculated: false, ManualCalories: calories));
    }

    private static async Task<Guid> RepeatAsync(HttpClient client, string route, RepeatMealHttpRequest request) {
        using HttpResponseMessage response = await client.PostAsJsonAsync(route, request);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        JsonElement body = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Pasta", body.GetProperty("comment").GetString());
        Assert.Equal(430, body.GetProperty("totalCalories").GetDouble());
        Assert.Equal("Pasta", body.GetProperty("aiSessions")[0].GetProperty("items")[0].GetProperty("nameEn").GetString());
        return body.GetProperty("id").GetGuid();
    }

    [ExcludeFromCodeCoverage]
    private sealed class EditAfterMealRead : DbCommandInterceptor {
        public Func<CancellationToken, Task>? Edit { get; set; }

        public override async ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command, CommandExecutedEventData eventData, DbDataReader result,
            CancellationToken cancellationToken = default) {
            if (Edit is { } edit && command.CommandText.Contains("FROM \"Meals\"", StringComparison.Ordinal)) {
                Edit = null;
                await edit(cancellationToken);
            }
            return result;
        }
    }
}
