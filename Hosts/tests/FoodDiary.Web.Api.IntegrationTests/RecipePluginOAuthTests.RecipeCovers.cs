using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Application.Abstractions.Common;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Images.Infrastructure.Providers.Options;
using FoodDiary.Modules.Images.Infrastructure.Providers.Services;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Presentation.Api.Policies;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class RecipePluginOAuthTests {
    [RequiresDockerFact]
    public async Task RecipeCoverIsScopedPrivateAndReplayedAfterTheFileUrlRefreshes() {
        byte[] png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAF0lEQVR4nGP4emtB9exghqYNMV/vrgcAN6QH6H1PhM4AAAAASUVORK5CYII=");
        using var file = new CoverResponseHandler(png);
        IObjectStorageClient storage = Substitute.For<IObjectStorageClient>();
        storage.GetPreSignedUploadUrl(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<string>(), Arg.Any<long>(), Arg.Any<DateTime>())
            .Returns("https://images.example.test/staging");
        storage.GetObjectInfoAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<CancellationToken>())
            .Returns(new StoredObjectInfo(png.Length, "image/png"));
        storage.GetObjectBytesAsync(Arg.Any<string>(), Arg.Any<string>(), Arg.Any<long>(), Arg.Any<CancellationToken>())
            .Returns(png);
        await using WebApplicationFactory<Program> app = factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services => {
            services.AddHttpClient(nameof(IRecipeCoverFileReader)).ConfigurePrimaryHttpMessageHandler(() => file);
            services.Replace(ServiceDescriptor.Singleton<IObjectStorageClient>(storage));
            services.Replace(ServiceDescriptor.Singleton<IImageStorageService, S3ImageStorageService>());
        }));
        using HttpClient browser = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = WebOrigin, AllowAutoRedirect = false });
        using HttpClient oauth = app.CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = Origin, AllowAutoRedirect = false, HandleCookies = false });
        await RegisterBrowserAsync(browser);
        string legacy = (await ConnectAsync(browser, oauth, RecipePluginAccess.RecipeScope)).GetProperty("access_token").GetString()!;
        string access = (await ConnectAsync(browser, oauth, RecipePluginAccess.CreateRecipesWithCoverScope)).GetProperty("access_token").GetString()!;
        using HttpRequestMessage discovery = CreateMcpRequest(access, "tools/list", new { _meta = McpClientMetadata() });
        using HttpResponseMessage discoveryResponse = await oauth.SendAsync(discovery);
        JsonElement tool = Assert.Single((await ReadMcpResultAsync(discoveryResponse)).GetProperty("tools").EnumerateArray(),
            candidate => string.Equals(candidate.GetProperty("name").GetString(), RecipePluginAccess.RecipeWithCoverTool, StringComparison.Ordinal));
        AssertTool(tool, RecipePluginAccess.RecipeWithCoverTool, RecipePluginAccess.CreateRecipesWithCoverScope,
            ["cover", "name", "servings", "steps"], openWorld: true);
        Assert.Equal("cover", tool.GetProperty("_meta").GetProperty("openai/fileParams")[0].GetString());
        AssertCoverFileSchema(tool.GetProperty("inputSchema"));

        JsonElement refused = await CallAsync(oauth, legacy, RecipePluginAccess.RecipeWithCoverTool,
            CoverArguments("https://files.oaiusercontent.com/test.png?signature=old"));
        Assert.Contains(RecipePluginAccess.CreateRecipesWithCoverScope, refused.GetProperty("_meta").GetRawText(), StringComparison.Ordinal);
        Assert.False(IsToolSuccess(await CallAsync(oauth, access, RecipePluginAccess.RecipeWithCoverTool,
            CoverArguments("https://files.oaiusercontent.com.example.test/test.png"))));
        Assert.Equal(0, file.RequestCount);

        JsonElement first = await CallAsync(oauth, access, RecipePluginAccess.RecipeWithCoverTool,
            CoverArguments("https://files.oaiusercontent.com/test.png?signature=old"));
        Assert.Equal(1, file.RequestCount);
        JsonElement saved = Payload(first);
        Guid recipeId = saved.GetProperty("id").GetGuid();
        Assert.True(saved.GetProperty("hasCover").GetBoolean());
        JsonElement replay = await CallAsync(oauth, access, RecipePluginAccess.RecipeWithCoverTool,
            CoverArguments("https://files.oaiusercontent.com/test.png?signature=new"));
        Assert.Equal(recipeId, SavedId(replay));
        Assert.Equal(1, file.RequestCount);

        JsonElement recipe = await browser.GetFromJsonAsync<JsonElement>($"/api/v1/recipes/{recipeId:D}");
        var assetId = new ImageAssetId(recipe.GetProperty("imageAssetId").GetGuid());
        await using AsyncServiceScope scope = app.Services.CreateAsyncScope();
        FoodDiaryDbContext context = scope.ServiceProvider.GetRequiredService<FoodDiaryDbContext>();
        ImageAsset asset = await context.Set<ImageAsset>().AsNoTracking().SingleAsync(candidate => candidate.Id == assetId);
        S3Options options = scope.ServiceProvider.GetRequiredService<IOptions<S3Options>>().Value;
        Assert.Multiple(
            () => Assert.Equal("Private", recipe.GetProperty("visibility").GetString()),
            () => Assert.True(asset.IsPrivate),
            () => Assert.True(asset.IsConfirmed));
        await storage.Received(2).PutObjectBytesAsync(options.StagingBucket, Arg.Any<string>(), "image/png",
            Arg.Any<ReadOnlyMemory<byte>>(), Arg.Any<CancellationToken>());
        await storage.DidNotReceive().PutObjectBytesAsync(options.Bucket, Arg.Any<string>(), Arg.Any<string>(),
            Arg.Any<ReadOnlyMemory<byte>>(), Arg.Any<CancellationToken>());

        string productWriter = (await ConnectAsync(browser, oauth, RecipePluginAccess.CreateProductsScope))
            .GetProperty("access_token").GetString()!;
        JsonElement product = Payload(await CallAsync(oauth, productWriter, RecipePluginAccess.CreateProductTool,
            ProductWithPhotoArguments("https://files.oaiusercontent.com/test.png?signature=old")));
        Assert.Equal(1, product.GetProperty("photoCount").GetInt32());
        Guid productId = product.GetProperty("id").GetGuid();
        JsonElement retried = await CallAsync(oauth, productWriter, RecipePluginAccess.CreateProductTool,
            ProductWithPhotoArguments("https://files.oaiusercontent.com/test.png?signature=new"));
        Assert.Equal(productId, SavedId(retried));
        Assert.Equal(2, file.RequestCount);

        JsonElement savedProduct = await browser.GetFromJsonAsync<JsonElement>($"/api/v1/products/{productId:D}");
        JsonElement galleryItem = Assert.Single(savedProduct.GetProperty("images").EnumerateArray());
        Assert.Equal(savedProduct.GetProperty("imageAssetId").GetGuid(), galleryItem.GetProperty("imageAssetId").GetGuid());
    }

    private static object ProductWithPhotoArguments(string downloadUrl) => new {
        name = "Private chickpeas with photo",
        productType = "Other",
        unit = "g",
        baseAmount = 100,
        defaultPortionAmount = 100,
        nutrition = new { caloriesKcal = 125, proteinG = 7, fatG = 3, carbsG = 17, fiberG = 5, alcoholG = 0 },
        photos = new[] { new { download_url = downloadUrl, file_id = "file-fooddiary-product" } },
    };

    private static object CoverArguments(string downloadUrl) => new {
        name = "Beans with a cover",
        servings = 2,
        steps = new[] { new { description = "Warm the beans.", ingredients = new[] { new { name = "Beans", amountText = "250 g" } } } },
        cover = new { download_url = downloadUrl, file_id = "file-fooddiary-cover" },
    };

    private static void AssertCoverFileSchema(JsonElement schema) {
        JsonElement cover = schema.GetProperty("properties").GetProperty("cover");
        if (cover.TryGetProperty("$ref", out JsonElement reference)) {
            cover = schema.GetProperty("$defs").GetProperty(reference.GetString()!.Split('/')[^1]);
        }
        Assert.Equal(new[] { "download_url", "file_id" }, cover.GetProperty("required").EnumerateArray()
            .Select(field => field.GetString()).Order(StringComparer.Ordinal), StringComparer.Ordinal);
        Assert.Equal(new[] { "download_url", "file_id", "file_name", "mime_type" }, cover.GetProperty("properties").EnumerateObject()
            .Select(field => field.Name).Order(StringComparer.Ordinal), StringComparer.Ordinal);
    }

    [ExcludeFromCodeCoverage]
    private sealed class CoverResponseHandler(byte[] body) : HttpMessageHandler {
        public int RequestCount { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            RequestCount++;
            var response = new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(body) };
            response.Content.Headers.ContentType = new MediaTypeHeaderValue("image/png");
            return Task.FromResult(response);
        }
    }
}
