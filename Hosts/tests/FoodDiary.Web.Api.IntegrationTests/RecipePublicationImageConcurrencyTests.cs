using System.Data.Common;
using System.Net;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Recipes.Presentation.Requests;
using FoodDiary.Modules.Recipes.Presentation.Responses;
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
    [RequiresDockerFact]
    public async Task PendingStepDraft_OnlyDetailCanAuthorizeReplacementAsync() {
        await using WebApplicationFactory<Program> host = WithModeration();
        await using AsyncServiceScope scope = host.Services.CreateAsyncScope();
        using HttpClient browser = host.CreateClient();
        (Recipe recipe, ImageAsset photo) = await SeedAsync(scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>(), browser);
        string route = $"/api/v1/recipes/{recipe.Id.Value}";
        RecipeHttpResponse? original = await browser.GetFromJsonAsync<RecipeHttpResponse>(route);
        Assert.NotNull(original);
        Assert.NotNull(original.Revision);
        var draft = new RecipeStepHttpRequest(Title: null, "Whisk",
            [new RecipeIngredientHttpRequest(ProductId: null, NestedRecipeId: null, 0) { TextName = "Pepper", AmountText = "one pinch" }],
            ImageUrl: null, ImageAssetId: null) { ImageAssetIds = [photo.Id.Value] };
        using HttpResponseMessage submitted = await browser.PatchAsJsonAsync($"{route}?expectedRevision={original.Revision}",
            new { visibility = "Public", calculateNutritionAutomatically = true, steps = new[] { draft } });
        submitted.EnsureSuccessStatusCode();
        RecipeHttpResponse? pending = await submitted.Content.ReadFromJsonAsync<RecipeHttpResponse>();
        Assert.NotNull(pending);
        Guid publicationId = Assert.NotNull(pending.PublicationRevisionId);

        JsonElement page = await browser.GetFromJsonAsync<JsonElement>("/api/v1/recipes?includePublic=false&page=1&limit=10");
        JsonElement overview = await browser.GetFromJsonAsync<JsonElement>("/api/v1/recipes/overview?includePublic=false");
        JsonElement explore = await browser.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/explore?search={Uri.EscapeDataString(recipe.Name)}");
        RecipeHttpResponse summary = ReadSummary(page, recipe.Id.Value);
        RecipeHttpResponse overviewItem = ReadSummary(overview.GetProperty("allRecipes"), recipe.Id.Value);
        RecipeHttpResponse publicItem = ReadSummary(explore, recipe.Id.Value);
        RecipeStepHttpResponse oldStep = Assert.Single(summary.Steps);
        RecipeIngredientHttpResponse oldIngredient = Assert.Single(oldStep.Ingredients);
        Assert.Multiple(
            () => Assert.Equal("Pending", summary.PublicationStatus),
            () => Assert.Equal(publicationId, summary.PublicationRevisionId),
            () => Assert.Equal(publicationId, overviewItem.PublicationRevisionId),
            () => Assert.Null(publicItem.PublicationRevisionId),
            () => Assert.Null(publicItem.PublicationStatus),
            () => Assert.Equal("Mix", oldStep.Instruction),
            () => Assert.Equal("Salt", oldIngredient.TextName),
            () => Assert.Empty(oldStep.Images));

        var staleStep = new RecipeStepHttpRequest(oldStep.Title, oldStep.Instruction,
            [new RecipeIngredientHttpRequest(ProductId: null, NestedRecipeId: null, 0) {
                TextName = oldIngredient.TextName, AmountText = oldIngredient.AmountText,
            }],
            oldStep.ImageUrl, oldStep.ImageAssetId) { ImageAssetIds = [] };
        var replacement = new { calculateNutritionAutomatically = true, steps = new[] { staleStep } };
        using HttpResponseMessage missing = await browser.PatchAsJsonAsync(route, replacement);
        Assert.Equal(HttpStatusCode.BadRequest, missing.StatusCode);
        // A cached list from before the fix carried the same revision as the editor.
        string legacy = $"{original.Revision}.{publicationId:N}";
        using HttpResponseMessage stale = await browser.PatchAsJsonAsync($"{route}?expectedRevision={legacy}", replacement);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
        JsonElement error = await stale.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Recipe.Changed", error.GetProperty("error").GetString());

        RecipeHttpResponse? detail = await browser.GetFromJsonAsync<RecipeHttpResponse>(route);
        Assert.NotNull(detail);
        Assert.NotNull(detail.Revision);
        RecipeStepHttpResponse step = Assert.Single(detail.Steps);
        RecipeIngredientHttpResponse ingredient = Assert.Single(step.Ingredients);
        RecipeImageHttpResponse image = Assert.Single(step.Images);
        Assert.Multiple(
            () => Assert.Equal(publicationId, detail.PublicationRevisionId),
            () => Assert.Equal(pending.Revision, detail.Revision),
            () => Assert.Equal("Whisk", step.Instruction),
            () => Assert.Equal("Pepper", ingredient.TextName),
            () => Assert.Equal("one pinch", ingredient.AmountText),
            () => Assert.Equal(photo.Id.Value, image.ImageAssetId));
        using HttpResponseMessage saved = await browser.PatchAsJsonAsync($"{route}?expectedRevision={detail.Revision}",
            new { calculateNutritionAutomatically = true, steps = new[] { draft with { Description = "Whisk gently" } } });
        saved.EnsureSuccessStatusCode();
        RecipeHttpResponse? edited = await browser.GetFromJsonAsync<RecipeHttpResponse>(route);
        Assert.NotNull(edited);
        Assert.Equal("Whisk gently", Assert.Single(edited.Steps).Instruction);
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task DeleteAndSubmitAfterBothChecks_OnlyTheWinnerCanCommitAsync(bool deleteWins) {
        var pause = new BeforeWrite(deleteWins ? "INSERT INTO \"RecipePublicationRevisions\"" : "DELETE FROM \"ImageAssets\"");
        await using WebApplicationFactory<Program> host = WithModeration(pause);
        await using AsyncServiceScope observer = host.Services.CreateAsyncScope();
        FoodDiaryDbContext database = observer.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        using HttpClient browser = host.CreateClient();
        (Recipe recipe, ImageAsset photo) = await SeedAsync(database, browser);
        string key = photo.ObjectKey;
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

    private static RecipeHttpResponse ReadSummary(JsonElement page, Guid recipeId) {
        JsonElement listed = Assert.Single(page.GetProperty("data").EnumerateArray());
        RecipeHttpResponse? summary = listed.Deserialize<RecipeHttpResponse>(JsonSerializerOptions.Web);
        Assert.NotNull(summary);
        Assert.Multiple(
            () => Assert.Equal(recipeId, summary.Id),
            () => Assert.True(summary.IsOwnedByCurrentUser),
            () => Assert.Null(summary.Revision));
        return summary;
    }

    private WebApplicationFactory<Program> WithModeration(BeforeWrite? pause = null) =>
        factory.WithWebHostBuilder(builder => {
            builder.ConfigureAppConfiguration((_, configuration) => configuration.AddInMemoryCollection(
                new Dictionary<string, string?>(StringComparer.Ordinal) { ["RecipeModeration:Enabled"] = "true" }));
            if (pause is not null) {
                builder.ConfigureServices(services =>
                    services.AddDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(pause)));
            }
        });

    private static async Task<(Recipe Recipe, ImageAsset Photo)> SeedAsync(FoodDiaryDbContext database, HttpClient browser) {
        var owner = User.Create($"recipe-photo-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(owner.Id, $"Original {Guid.NewGuid():N}", 2);
        recipe.AddStep(1, "Mix").AddTextIngredient("Salt", "to taste");
        string key = $"images/{Guid.NewGuid():N}.webp";
        var photo = ImageAsset.Create(owner.Id, key, $"https://example.test/{key}", keepPrivate: true);
        photo.Confirm();
        database.AddRange(owner, recipe, photo);
        await database.SaveChangesAsync();
        database.ChangeTracker.Clear();
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.AuthenticateHeader, "true");
        browser.DefaultRequestHeaders.Add(TestAuthenticationHandler.UserIdHeader, owner.Id.Value.ToString());
        return (recipe, photo);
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
