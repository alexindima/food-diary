using System.Data.Common;
using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class RecipePublicationImageConcurrencyTests(TestAuthApiWebApplicationFactory factory)
    : IClassFixture<TestAuthApiWebApplicationFactory> {
    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task DeleteAndSubmitAfterBothChecks_OnlyTheWinnerCanCommitAsync(bool deleteWins) {
        var pause = new BeforeWrite(deleteWins ? "INSERT INTO \"RecipePublicationRevisions\"" : "DELETE FROM \"ImageAssets\"");
        await using WebApplicationFactory<Program> host = factory.WithWebHostBuilder(builder => {
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>(StringComparer.Ordinal) { ["RecipeModeration:Enabled"] = "true" }));
            builder.ConfigureServices(services =>
                services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(pause)));
        });
        await using AsyncServiceScope observer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext database = observer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        var owner = User.Create($"recipe-photo-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(owner.Id, "Original", 2);
        recipe.AddStep(1, "Mix").AddTextIngredient("Salt", "to taste");
        string key = $"images/{Guid.NewGuid():N}.webp";
        var photo = ImageAsset.Create(owner.Id, key, $"https://example.test/{key}", keepPrivate: true);
        photo.Confirm();
        database.AddRange(owner, recipe, photo);
        await database.SaveChangesAsync();
        database.ChangeTracker.Clear();

        using HttpClient browser = host.CreateClient();
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, owner.Id.Value.ToString());
        string editRoute = await EditorRoute.ForCurrentAsync(browser, $"/api/v1/recipes/{recipe.Id.Value}");
        string deleteRoute = $"/api/v1/images/{photo.Id.Value}";
        using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(25));
        Task<HttpResponseMessage> SubmitAsync(CancellationToken token) => browser.PatchAsJsonAsync(editRoute, new {
            name = "With photo",
            visibility = "Public",
            language = "en",
            imageAssetIds = new[] { photo.Id.Value },
            calculateNutritionAutomatically = true,
        }, token);

        pause.Commit = async token => {
            using HttpResponseMessage winner = deleteWins
                ? await browser.DeleteAsync(deleteRoute, token)
                : await SubmitAsync(token);
            winner.EnsureSuccessStatusCode();
        };
        using HttpResponseMessage loser = deleteWins
            ? await SubmitAsync(limit.Token)
            : await browser.DeleteAsync(deleteRoute, limit.Token);
        Assert.True(pause.Committed);
        JsonElement error = await loser.Content.ReadFromJsonAsync<JsonElement>(limit.Token);
        if (deleteWins && loser.StatusCode == HttpStatusCode.NotFound) {
            // PostgreSQL can abort the serializable attempt while validating the FK. A full
            // retry then sees the committed deletion in the ordinary ownership check.
            Assert.Equal("Image.NotFound", error.GetProperty("error").GetString());
        } else {
            Assert.Equal(HttpStatusCode.Conflict, loser.StatusCode);
            Assert.Equal("Concurrency.Conflict", error.GetProperty("error").GetString());
        }
        Assert.Equal(!deleteWins, await database.ImageAssets.AnyAsync(asset => asset.Id == photo.Id, limit.Token));
        Assert.Equal(!deleteWins, await database.Set<RecipePublicationRevision>().AsNoTracking()
            .AnyAsync(revision => revision.RecipeId == recipe.Id && revision.IsCurrent, limit.Token));
        Assert.Equal(!deleteWins, await database.Set<RecipePublicationImageReference>().AsNoTracking()
            .AnyAsync(image => image.AssetId == photo.Id && image.ActiveAssetId == photo.Id, limit.Token));
        Assert.Equal(deleteWins ? 3 : 0, await database.ImageObjectDeletionOutbox
            .CountAsync(message => message.ObjectKey == key || message.ObjectKey == $"private-confirmed/{key}", limit.Token));
        if (!deleteWins) {
            using HttpResponseMessage retry = await browser.DeleteAsync(deleteRoute, limit.Token);
            Assert.Equal(HttpStatusCode.Conflict, retry.StatusCode);
            JsonElement retryError = await retry.Content.ReadFromJsonAsync<JsonElement>(limit.Token);
            Assert.Equal("Image.InUse", retryError.GetProperty("error").GetString());
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class BeforeWrite(string statement) : DbCommandInterceptor {
        public Func<CancellationToken, Task>? Commit { get; set; }
        public bool Committed { get; private set; }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            if (Commit is { } commit && command.CommandText.Contains(statement, StringComparison.Ordinal)) {
                Commit = null;
                await commit(cancellationToken);
                Committed = true;
            }
            return result;
        }
    }
}
