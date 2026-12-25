using System.Text.Json;
using FoodDiary.Web.Api.IntegrationTests.TestInfrastructure;
using Swashbuckle.AspNetCore.SwaggerGen;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ApplicationModels;

namespace FoodDiary.Web.Api.IntegrationTests;

[ExcludeFromCodeCoverage]
public sealed class OpenApiSdkExportTests(TransportApiWebApplicationFactory factory)
    : IClassFixture<TransportApiWebApplicationFactory> {
    [Fact]
    public async Task ExportOpenApiAsync() {
        await using WebApplicationFactory<Program> sdkFactory = CreateSdkFactory();
        using HttpClient client = sdkFactory.CreateClient();
        string content = await client.GetStringAsync("/swagger/v1/swagger.json", CancellationToken.None);
        using var document = JsonDocument.Parse(content);
        Assert.True(document.RootElement.TryGetProperty("openapi", out _));
        Assert.True(document.RootElement.GetProperty("paths").TryGetProperty("/api/v{version}/products", out _));

        string? exportPath = Environment.GetEnvironmentVariable("FOODDIARY_SDK_OPENAPI_PATH");
        if (!string.IsNullOrWhiteSpace(exportPath)) {
            string absolutePath = Path.GetFullPath(exportPath);
            Directory.CreateDirectory(Path.GetDirectoryName(absolutePath)!);
            await File.WriteAllTextAsync(absolutePath, content, CancellationToken.None);
        }
    }

    [Fact]
    public async Task PreserveNullableReferenceContractsAsync() {
        await using WebApplicationFactory<Program> sdkFactory = CreateSdkFactory();
        using HttpClient client = sdkFactory.CreateClient();
        string content = await client.GetStringAsync("/swagger/v1/swagger.json", CancellationToken.None);
        using var document = JsonDocument.Parse(content);
        JsonElement schemas = document.RootElement["components"]["schemas"];

        JsonElement bleeding = schemas["UpsertCycleDayHttpRequest"]["properties"]["bleeding"];
        Assert.True(bleeding.GetProperty("nullable").GetBoolean());
        Assert.Equal("#/components/schemas/BleedingLogHttpModel", bleeding["allOf"][0]["$ref"].GetString());

        JsonElement vision = schemas["FoodRecognitionJobHttpResponse"]["properties"]["vision"];
        Assert.True(vision.GetProperty("nullable").GetBoolean());
        JsonElement name = schemas["MealPlanHttpResponse"]["properties"]["name"];
        Assert.False(name.TryGetProperty("nullable", out JsonElement nullableName) && nullableName.GetBoolean());
    }

    [Fact]
    public async Task VerifyOpenApiContractSnapshotsAsync() {
        using HttpClient client = factory.CreateClient();
        string content = await client.GetStringAsync("/swagger/v1/swagger.json", CancellationToken.None);
        using var document = JsonDocument.Parse(content);
        JsonElement root = document.RootElement;
        await PresentationBoundaryIntegrationTests.AssertSnapshotAsync("openapi-full-contract.json",
            PresentationBoundaryIntegrationTests.BuildFullOpenApiSnapshot(root));
        await PresentationBoundaryIntegrationTests.AssertSnapshotAsync("openapi-focused-contract.json",
            PresentationBoundaryIntegrationTests.BuildFocusedOpenApiSnapshot(root));
        await PresentationBoundaryIntegrationTests.AssertSnapshotAsync("openapi-auth-admin-contract.json",
            PresentationBoundaryIntegrationTests.BuildAuthAdminOpenApiSnapshot(root));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task AdminPromptRevisionsAreRequiredOnReadAndOptionalForCreateAsync(bool forSdk) {
        await using WebApplicationFactory<Program> sdkFactory = CreateSdkFactory();
        using HttpClient client = forSdk ? sdkFactory.CreateClient() : factory.CreateClient();
        using var document = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json", CancellationToken.None));
        JsonElement schemas = document.RootElement["components"]["schemas"];
        JsonElement response = schemas.GetProperty("AdminAiPromptHttpResponse");
        Assert.Contains(response.GetProperty("required").EnumerateArray(),
            value => string.Equals(value.GetString(), "revision", StringComparison.Ordinal));
        JsonElement revision = response["properties"]["revision"];
        Assert.Equal("string", revision.GetProperty("type").GetString());
        Assert.False(revision.TryGetProperty("nullable", out JsonElement nullable) && nullable.GetBoolean());
        JsonElement request = schemas.GetProperty("AdminAiPromptUpsertHttpRequest");
        if (request.TryGetProperty("required", out JsonElement required)) {
            Assert.DoesNotContain(required.EnumerateArray(),
                value => string.Equals(value.GetString(), "expectedRevision", StringComparison.Ordinal));
        }
        Assert.True(request["properties"]["expectedRevision"]["nullable"].GetBoolean());
        JsonElement responses = document.RootElement["paths"]["/api/v{version}/admin/ai-prompts/{key}/{locale}"]["put"]["responses"];
        Assert.True(responses.TryGetProperty("409", out _));
    }

    [Fact]
    public async Task ShoppingListRevisionsAreRequiredNonNullableAndConflictIsDocumentedAsync() {
        await using WebApplicationFactory<Program> sdkFactory = CreateSdkFactory();
        using HttpClient client = sdkFactory.CreateClient();
        using var document = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json", CancellationToken.None));
        JsonElement schemas = document.RootElement["components"]["schemas"];
        foreach ((string schemaName, string propertyName) in new[] {
                     ("UpdateShoppingListHttpRequest", "expectedRevision"),
                     ("ShoppingListHttpResponse", "revision"),
                 }) {
            JsonElement schema = schemas.GetProperty(schemaName);
            Assert.Contains(schema.GetProperty("required").EnumerateArray(),
                value => string.Equals(value.GetString(), propertyName, StringComparison.Ordinal));
            JsonElement property = schema["properties"][propertyName];
            Assert.Equal("string", property.GetProperty("type").GetString());
            Assert.False(property.TryGetProperty("nullable", out JsonElement nullable) && nullable.GetBoolean());
        }
        JsonElement update = schemas.GetProperty("UpdateShoppingListHttpRequest");
        foreach (string optionalProperty in new[] { "name", "items" }) {
            Assert.DoesNotContain(update.GetProperty("required").EnumerateArray(),
                value => string.Equals(value.GetString(), optionalProperty, StringComparison.Ordinal));
            Assert.True(update["properties"][optionalProperty]["nullable"].GetBoolean());
        }
        JsonElement responses = document.RootElement["paths"]["/api/v{version}/shopping-lists/{id}"]["patch"]["responses"];
        Assert.True(responses.TryGetProperty("409", out _));
    }

    [Fact]
    public async Task IncludeInternalTelemetryOnlyInSdkViewAsync() {
        await using WebApplicationFactory<Program> sdkFactory = CreateSdkFactory();
        using HttpClient sdkClient = sdkFactory.CreateClient();
        using var sdk = JsonDocument.Parse(await sdkClient.GetStringAsync("/swagger/v1/swagger.json", CancellationToken.None));
        using HttpClient publicClient = factory.CreateClient();
        using var published = JsonDocument.Parse(await publicClient.GetStringAsync("/swagger/v1/swagger.json", CancellationToken.None));
        foreach (string path in new[] { "/api/v{version}/logs", "/api/v{version}/marketing/attribution-events", "/api/v{version}/marketing/attribution-events/signup" }) {
            Assert.True(sdk.RootElement.GetProperty("paths").TryGetProperty(path, out _));
            Assert.False(published.RootElement.GetProperty("paths").TryGetProperty(path, out _));
        }
    }

    private WebApplicationFactory<Program> CreateSdkFactory() => factory.WithWebHostBuilder(builder => builder.ConfigureServices(services => {
        // Only the generation view includes internal telemetry and CLR nullable metadata.
        services.Configure<MvcOptions>(options => options.Conventions.Add(new SdkApiVisibilityConvention()));
        services.PostConfigure<SchemaGeneratorOptions>(options => {
            options.SupportNonNullableReferenceTypes = true;
            options.UseAllOfToExtendReferenceSchemas = true;
        });
    }));

    [ExcludeFromCodeCoverage]
    private sealed class SdkApiVisibilityConvention : IApplicationModelConvention {
        public void Apply(ApplicationModel application) {
            foreach (ControllerModel controller in application.Controllers) {
                if (controller.ControllerType.FullName is not (
                    "FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs.LogsController" or
                    "FoodDiary.Modules.Marketing.Presentation.Controllers.MarketingAttributionController")) {
                    continue;
                }
                controller.ApiExplorer.IsVisible = true;
                foreach (ActionModel action in controller.Actions) {
                    action.ApiExplorer.IsVisible = true;
                }
            }
        }
    }
}
