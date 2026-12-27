using System.Globalization;
using System.Net;
using System.Text.Json;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Billing.Presentation;
using FoodDiary.Modules.Dietologist.Presentation;
using FoodDiary.Modules.Export.Presentation;
using FoodDiary.Modules.OpenFoodFacts.Presentation;
using FoodDiary.Modules.Products.Presentation;
using FoodDiary.Modules.Usda.Presentation;
using FoodDiary.Modules.Wearables.Application.Abstractions.Common;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class PresentationBoundaryIntegrationTests {
    [RequiresDockerFact]
    public async Task SwaggerJson_ContainsExpectedPresentationRoutes() {
        HttpClient client = apiFactory.CreateClient();

        HttpResponseMessage response = await client.GetAsync("/swagger/v1/swagger.json");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        JsonElement paths = json.RootElement.GetProperty("paths");
        string[] pathNames = [.. paths.EnumerateObject().Select(property => property.Name)];

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains(pathNames, path => string.Equals(path, "/api/v{version}/products", StringComparison.OrdinalIgnoreCase));
        Assert.Contains(pathNames, path => string.Equals(path, "/api/v{version}/auth/register", StringComparison.OrdinalIgnoreCase));
        Assert.Contains(pathNames, path => string.Equals(path, "/api/v{version}/recipes", StringComparison.OrdinalIgnoreCase));
        Assert.Contains(pathNames, path => string.Equals(path, "/api/v{version}/statistics", StringComparison.OrdinalIgnoreCase));
        Assert.Contains(pathNames, path => string.Equals(path, "/api/v{version}/admin/dashboard", StringComparison.OrdinalIgnoreCase));
        Assert.True(json.RootElement.TryGetProperty("openapi", out _));
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_DeclaresBearerSecurityOnlyForAuthorizedOperations() {
        HttpClient client = apiFactory.CreateClient();

        HttpResponseMessage response = await client.GetAsync("/swagger/v1/swagger.json");
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        JsonElement securitySchemes = json.RootElement["components"]
            ["securitySchemes"]["Bearer"];
        JsonElement authorizedSecurityRequirement = json.RootElement["paths"]
            ["/api/v{version}/products"]["get"]
            ["security"][0]["Bearer"];
        JsonElement anonymousSecurity = json.RootElement["paths"]
            ["/api/v{version}/auth/login"]["post"]
            ["security"];

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("http", securitySchemes.GetProperty("type").GetString());
        Assert.Equal("bearer", securitySchemes.GetProperty("scheme").GetString());
        Assert.Equal("JWT", securitySchemes.GetProperty("bearerFormat").GetString());
        Assert.False(json.RootElement.TryGetProperty("security", out _));
        Assert.Equal(JsonValueKind.Array, authorizedSecurityRequirement.ValueKind);
        Assert.Equal(0, anonymousSecurity.GetArrayLength());
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_HidesCurrentUserBindingAndDocumentsIdempotencyHeader() {
        HttpClient client = apiFactory.CreateClient();
        using var json = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        JsonElement paths = json.RootElement.GetProperty("paths");

        JsonElement[] allParameters = [.. paths.EnumerateObject()
            .SelectMany(static path => path.Value.EnumerateObject())
            .Where(static operation => operation.Value.ValueKind == JsonValueKind.Object)
            .SelectMany(static operation => operation.Value.TryGetProperty("parameters", out JsonElement parameters)
                ? parameters.EnumerateArray()
                : [])];
        Assert.DoesNotContain(allParameters, static parameter =>
            parameter.TryGetProperty("in", out JsonElement location) &&
            string.Equals(location.GetString(), "query", StringComparison.Ordinal) &&
            parameter.TryGetProperty("name", out JsonElement name) &&
            name.GetString() is "userId" or "actorUserId");

        JsonElement productCreate = paths["/api/v{version}/products"]["post"];
        JsonElement idempotencyParameter = Assert.Single(productCreate.GetProperty("parameters").EnumerateArray(), static parameter =>
            string.Equals(parameter.GetProperty("name").GetString(), "Idempotency-Key", StringComparison.Ordinal));
        JsonElement schema = idempotencyParameter.GetProperty("schema");

        Assert.Multiple(
            () => Assert.Equal("header", idempotencyParameter.GetProperty("in").GetString()),
            () => Assert.False(idempotencyParameter.TryGetProperty("required", out JsonElement optionalRequired) &&
                optionalRequired.GetBoolean()),
            () => Assert.Equal(1, schema.GetProperty("minLength").GetInt32()),
            () => Assert.Equal(128, schema.GetProperty("maxLength").GetInt32()),
            () => Assert.True(productCreate.GetProperty("responses").TryGetProperty("400", out _)),
            () => Assert.True(productCreate.GetProperty("responses").TryGetProperty("409", out _)),
            () => Assert.True(productCreate.GetProperty("responses").TryGetProperty("503", out _)));

        JsonElement aiCreate = paths["/api/v{version}/ai/food/vision"]["post"];
        JsonElement requiredIdempotency = Assert.Single(aiCreate.GetProperty("parameters").EnumerateArray(), static parameter =>
            string.Equals(parameter.GetProperty("name").GetString(), "Idempotency-Key", StringComparison.Ordinal));
        Assert.True(requiredIdempotency.GetProperty("required").GetBoolean());

        (string Path, string Method)[] retrySensitiveOperations = [
            ("/api/v{version}/recipes/{recipeId}/likes/toggle", "post"),
            ("/api/v{version}/hydrations", "post"),
            ("/api/v{version}/fasting/start", "post"),
            ("/api/v{version}/wearables/{provider}/connect", "post"),
            ("/api/v{version}/waist-entries", "post"),
            ("/api/v{version}/admin/lessons/import", "post"),
        ];
        Assert.All(retrySensitiveOperations, operation => {
            JsonElement endpoint = paths[operation.Path][operation.Method];
            JsonElement parameter = Assert.Single(endpoint.GetProperty("parameters").EnumerateArray(), static value =>
                string.Equals(value.GetProperty("name").GetString(), "Idempotency-Key", StringComparison.Ordinal));
            Assert.True(parameter.GetProperty("required").GetBoolean());
        });

        JsonElement refresh = paths["/api/v{version}/auth/refresh"]["post"];
        Assert.False(refresh.TryGetProperty("parameters", out JsonElement refreshParameters) &&
            refreshParameters.EnumerateArray().Any(static parameter =>
                string.Equals(parameter.GetProperty("name").GetString(), "Idempotency-Key", StringComparison.Ordinal)));

        JsonElement dashboardTestEmail = paths["/api/v{version}/dashboard/test-email"]["post"];
        JsonElement scheduledTestNotification = paths["/api/v{version}/notifications/test/schedule"]["post"];
        Assert.Multiple(
            () => Assert.True(dashboardTestEmail.GetProperty("responses").TryGetProperty("429", out _)),
            () => Assert.True(scheduledTestNotification.GetProperty("responses").TryGetProperty("429", out _)));
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_ResourceAndSecretLimitedActions_DocumentTooManyRequests() {
        HttpClient client = apiFactory.CreateClient();
        using var json = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        JsonElement paths = json.RootElement.GetProperty("paths");
        (string Path, string Method)[] operations = [
            ("/api/v{version}/users/password", "patch"),
            ("/api/v{version}/export/diary", "get"),
            ("/api/v{version}/export/cycle", "get"),
            ("/api/v{version}/export/cycle/sensitive", "post"),
            ("/api/v{version}/export/cycle/sensitive/code", "post"),
            ("/api/v{version}/dietologist/accept", "post"),
            ("/api/v{version}/dietologist/decline", "post"),
            ("/api/v{version}/billing/checkout-session", "post"),
            ("/api/v{version}/billing/portal-session", "post"),
            ("/api/v{version}/admin/email-templates/test", "post"),
            ("/api/v{version}/auth/telegram/link", "post"),
            ("/api/v{version}/wearables/{provider}/auth-url", "get"),
        ];

        foreach ((string path, string method) in operations) {
            Assert.True(
                paths[path][method]["responses"].TryGetProperty("429", out _),
                $"{method.ToUpperInvariant()} {path} must document HTTP 429.");
        }
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_WearableAuthUrl_DocumentsBoundedRequiredState() {
        HttpClient client = apiFactory.CreateClient();
        using var json = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        JsonElement operation = json.RootElement["paths"]
            ["/api/v{version}/wearables/{provider}/auth-url"]["get"];
        JsonElement state = Assert.Single(operation.GetProperty("parameters").EnumerateArray(), static parameter =>
            string.Equals(parameter.GetProperty("name").GetString(), "state", StringComparison.Ordinal));
        JsonElement stateSchema = state.GetProperty("schema");

        Assert.Multiple(
            () => Assert.True(state.GetProperty("required").GetBoolean()),
            () => Assert.Equal(
                WearableInputLimits.MaximumOAuthStateLength,
                stateSchema.GetProperty("maxLength").GetInt32()),
            () => Assert.True(operation.GetProperty("responses").TryGetProperty("403", out _)),
            () => Assert.True(operation.GetProperty("responses").TryGetProperty("429", out _)));
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_DocumentsScalarAndOAuthInputBounds() {
        HttpClient client = apiFactory.CreateClient();
        using var json = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        JsonElement paths = json.RootElement.GetProperty("paths");

        (string Path, string Method, string Parameter, int MaximumLength)[] lengthCases = [
            ("/api/v{version}/billing/webhooks/{provider}", "post", "provider", BillingWebhookRequestLimits.MaximumProviderLength),
            ("/api/v{version}/open-food-facts/products/{barcode}", "get", "barcode", OpenFoodFactsRequestLimits.MaximumBarcodeLength),
            ("/api/v{version}/open-food-facts/products", "get", "search", OpenFoodFactsRequestLimits.MaximumSearchLength),
            ("/api/v{version}/products/suggestions", "get", "search", ProductSuggestionRequestLimits.MaximumSearchLength),
            ("/api/v{version}/usda/foods", "get", "search", UsdaRequestLimits.MaximumSearchLength),
            ("/api/v{version}/dietologist/recommendation-templates", "get", "search", DietologistRequestLimits.MaximumTemplateSearchLength),
            ("/api/v{version}/dietologist/clients/attention/{signalId}/state", "put", "signalId", DietologistRequestLimits.MaximumSignalIdLength),
            ("/api/v{version}/export/diary", "get", "reportOrigin", ExportRequestLimits.MaximumReportOriginLength),
        ];
        Assert.All(lengthCases, testCase => {
            JsonElement parameter = GetOpenApiParameter(paths, testCase.Path, testCase.Method, testCase.Parameter);
            Assert.Equal(testCase.MaximumLength, parameter["schema"]["maxLength"].GetInt32());
        });

        (string Path, string Parameter, int Minimum, int Maximum)[] rangeCases = [
            ("/api/v{version}/open-food-facts/products", "limit", OpenFoodFactsRequestLimits.MinimumLimit, OpenFoodFactsRequestLimits.MaximumLimit),
            ("/api/v{version}/products/suggestions", "limit", ProductSuggestionRequestLimits.MinimumLimit, ProductSuggestionRequestLimits.MaximumLimit),
            ("/api/v{version}/usda/foods", "limit", UsdaRequestLimits.MinimumLimit, UsdaRequestLimits.MaximumLimit),
            ("/api/v{version}/export/diary", "timeZoneOffsetMinutes", ExportRequestLimits.MinimumTimeZoneOffsetMinutes, ExportRequestLimits.MaximumTimeZoneOffsetMinutes),
        ];
        Assert.All(rangeCases, testCase => {
            JsonElement schema = GetOpenApiParameter(paths, testCase.Path, "get", testCase.Parameter).GetProperty("schema");
            Assert.Multiple(
                () => Assert.Equal(testCase.Minimum, schema.GetProperty("minimum").GetInt32()),
                () => Assert.Equal(testCase.Maximum, schema.GetProperty("maximum").GetInt32()));
        });

        JsonElement connectSchema = json.RootElement["components"]
            ["schemas"]["ConnectWearableHttpRequest"]
            ["properties"];
        Assert.Multiple(
            () => Assert.Equal(
                WearableInputLimits.MaximumAuthorizationCodeLength,
                connectSchema["code"]["maxLength"].GetInt32()),
            () => Assert.Equal(
                WearableInputLimits.MaximumProtectedOAuthStateLength,
                connectSchema["state"]["maxLength"].GetInt32()));
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_DocumentsGroupedQueryValidationConstraints() {
        HttpClient client = apiFactory.CreateClient();
        using var json = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        JsonElement paths = json.RootElement.GetProperty("paths");

        JsonElement lessonCategory = GetOpenApiParameter(paths, "/api/v{version}/lessons", "get", "Category")
            .GetProperty("schema");
        JsonElement recipeSort = GetOpenApiParameter(paths, "/api/v{version}/recipes/explore", "get", "SortBy")
            .GetProperty("schema");
        JsonElement weightSort = GetOpenApiParameter(paths, "/api/v{version}/weight-entries", "get", "Sort")
            .GetProperty("schema");
        JsonElement recipePage = GetOpenApiParameter(paths, "/api/v{version}/recipes", "get", "Page")
            .GetProperty("schema");
        JsonElement recipeLimit = GetOpenApiParameter(paths, "/api/v{version}/recipes", "get", "Limit")
            .GetProperty("schema");
        string[] recipeSortValues = [.. recipeSort.GetProperty("enum").EnumerateArray()
            .Select(static value => value.GetString() ?? string.Empty)];
        string[] weightSortValues = [.. weightSort.GetProperty("enum").EnumerateArray()
            .Select(static value => value.GetString() ?? string.Empty)];

        Assert.Multiple(
            () => Assert.Equal(PresentationQueryLimits.MaximumCategoryLength, lessonCategory.GetProperty("maxLength").GetInt32()),
            () => Assert.Equal(
                [PresentationQueryValues.Newest, PresentationQueryValues.Popular],
                recipeSortValues),
            () => Assert.Equal(PresentationQueryLimits.MaximumSortLength, recipeSort.GetProperty("maxLength").GetInt32()),
            () => Assert.Equal(PresentationQueryLimits.MinimumPage, recipePage.GetProperty("minimum").GetInt32()),
            () => Assert.Equal(PresentationQueryLimits.MaximumPage, recipePage.GetProperty("maximum").GetInt32()),
            () => Assert.Equal(1, recipePage.GetProperty("default").GetInt32()),
            () => Assert.Equal(PresentationQueryLimits.MinimumPageSize, recipeLimit.GetProperty("minimum").GetInt32()),
            () => Assert.Equal(PresentationQueryLimits.MaximumPageSize, recipeLimit.GetProperty("maximum").GetInt32()),
            () => Assert.Equal(10, recipeLimit.GetProperty("default").GetInt32()),
            () => Assert.Equal(
                [PresentationQueryValues.Ascending, PresentationQueryValues.Descending],
                weightSortValues));
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_AllNumericQueryParameters_DocumentConsistentRanges() {
        HttpClient client = apiFactory.CreateClient();
        using var json = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        JsonElement paths = json.RootElement.GetProperty("paths");
        var violations = new List<string>();

        foreach (JsonProperty path in paths.EnumerateObject()) {
            foreach (JsonProperty operation in path.Value.EnumerateObject()) {
                if (!operation.Value.TryGetProperty("parameters", out JsonElement parameters) ||
                    parameters.ValueKind != JsonValueKind.Array) {
                    continue;
                }

                foreach (JsonElement parameter in parameters.EnumerateArray()) {
                    if (!parameter.TryGetProperty("in", out JsonElement location) ||
                        !string.Equals(location.GetString(), "query", StringComparison.Ordinal) ||
                        !parameter.TryGetProperty("schema", out JsonElement schema) ||
                        !IsNumericSchema(schema)) {
                        continue;
                    }

                    string name = parameter.GetProperty("name").GetString() ?? "<unnamed>";
                    string label = $"{operation.Name.ToUpperInvariant()} {path.Name} query '{name}'";
                    if (!schema.TryGetProperty("minimum", out JsonElement minimum) ||
                        minimum.ValueKind != JsonValueKind.Number) {
                        violations.Add($"{label} must document a numeric minimum.");
                        continue;
                    }

                    double minimumValue = minimum.GetDouble();
                    double? maximumValue = schema.TryGetProperty("maximum", out JsonElement maximum) &&
                        maximum.ValueKind == JsonValueKind.Number
                            ? maximum.GetDouble()
                            : null;
                    if (maximumValue is { } maximumBound && maximumBound < minimumValue) {
                        violations.Add($"{label} maximum must not be less than its minimum.");
                    }

                    if (schema.TryGetProperty("default", out JsonElement defaultValue) &&
                        defaultValue.ValueKind == JsonValueKind.Number) {
                        double numericDefault = defaultValue.GetDouble();
                        if (numericDefault < minimumValue
                            || (maximumValue is { } upperBound && numericDefault > upperBound)) {
                            violations.Add($"{label} default must be inside its documented range.");
                        }
                    }
                }
            }
        }

        Assert.Empty(violations);
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_AllRequestAndSuccessMediaSchemas_HaveCompleteShapes() {
        HttpClient client = apiFactory.CreateClient();
        using var json = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        JsonElement paths = json.RootElement.GetProperty("paths");
        var violations = new List<string>();

        foreach (JsonProperty path in paths.EnumerateObject()) {
            foreach (JsonProperty operation in path.Value.EnumerateObject()) {
                string operationLabel = $"{operation.Name.ToUpperInvariant()} {path.Name}";
                if (operation.Value.TryGetProperty("requestBody", out JsonElement requestBody)) {
                    if (requestBody.TryGetProperty("content", out JsonElement requestContent)) {
                        AddIncompleteMediaSchemaViolations(
                            violations,
                            requestContent,
                            $"{operationLabel} request body");
                    } else {
                        violations.Add($"{operationLabel} request body must document media types and schemas.");
                    }
                }

                if (!operation.Value.TryGetProperty("responses", out JsonElement responses)) {
                    continue;
                }

                foreach (JsonProperty response in responses.EnumerateObject()) {
                    if (response.Name.Length != 3 || response.Name[0] != '2' ||
                        !response.Value.TryGetProperty("content", out JsonElement responseContent)) {
                        continue;
                    }

                    AddIncompleteMediaSchemaViolations(
                        violations,
                        responseContent,
                        $"{operationLabel} response {response.Name}");
                }
            }
        }

        Assert.True(
            violations.Count == 0,
            $"Pagination query parameters must expose safe OpenAPI maximums:{Environment.NewLine}{string.Join(Environment.NewLine, violations)}");
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_DocumentsRequestArrayAndFileSchemaDetails() {
        HttpClient client = apiFactory.CreateClient();
        using var json = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        JsonElement paths = json.RootElement.GetProperty("paths");
        JsonElement loginBody = paths["/api/v{version}/auth/login"]["post"]
            ["requestBody"];
        JsonElement weightItems = paths["/api/v{version}/weight-entries"]["get"]
            ["responses"]["200"]
            ["content"]["application/json"]
            ["schema"]["items"];
        JsonElement exportResponse = paths["/api/v{version}/export/diary"]["get"]
            ["responses"]["200"];

        Assert.Multiple(
            () => Assert.Equal(
                "#/components/schemas/LoginHttpRequest",
                loginBody["content"]["application/json"]["schema"]["$ref"].GetString()),
            () => Assert.Equal(
                "#/components/schemas/WeightEntryHttpResponse",
                weightItems.GetProperty("$ref").GetString()),
            () => Assert.Equal("binary", exportResponse["content"]["text/csv"]["schema"]["format"].GetString()),
            () => Assert.Equal("binary", exportResponse["content"]["application/pdf"]["schema"]["format"].GetString()),
            () => Assert.True(exportResponse.GetProperty("headers").TryGetProperty("Content-Disposition", out _)));
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_DocumentsOptionalSuccessResponses() {
        HttpClient client = apiFactory.CreateClient();
        using var json = JsonDocument.Parse(await client.GetStringAsync("/swagger/v1/swagger.json"));
        JsonElement paths = json.RootElement.GetProperty("paths");
        string[] optionalPaths = [
            "/api/v{version}/cycles/current",
            "/api/v{version}/cycles/current/nutrition-summary",
            "/api/v{version}/cycles/privacy",
            "/api/v{version}/dietologist/my-dietologist",
            "/api/v{version}/dietologist/relationship",
            "/api/v{version}/fasting/current",
            "/api/v{version}/waist-entries/latest",
            "/api/v{version}/weekly-goals",
            "/api/v{version}/weight-entries/latest",
        ];

        Assert.All(optionalPaths, path => {
            JsonElement responses = paths
                [path]["get"]
                ["responses"];
            JsonElement successSchema = responses
                ["200"]
                ["content"]["application/json"]
                ["schema"];
            Assert.Multiple(
                () => Assert.True(responses.TryGetProperty("204", out _), $"GET {path} must document HTTP 204."),
                () => Assert.False(IsNullableSchema(successSchema), $"GET {path} must keep HTTP 200 object-only."));
        });
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_PaginationParametersExposeSafeMaximums() {
        HttpClient client = apiFactory.CreateClient();
        HttpResponseMessage response = await client.GetAsync("/swagger/v1/swagger.json");
        response.EnsureSuccessStatusCode();

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var violations = new List<string>();
        foreach (JsonProperty path in json.RootElement.GetProperty("paths").EnumerateObject()) {
            foreach (JsonProperty operation in path.Value.EnumerateObject()) {
                if (!operation.Value.TryGetProperty("parameters", out JsonElement parameters)) {
                    continue;
                }

                foreach (JsonElement parameter in parameters.EnumerateArray()) {
                    if (!parameter.TryGetProperty("in", out JsonElement location) ||
                        !string.Equals(location.GetString(), "query", StringComparison.Ordinal) ||
                        !parameter.TryGetProperty("name", out JsonElement nameElement)) {
                        continue;
                    }

                    string? name = nameElement.GetString();
                    if (name?.ToLowerInvariant() is "pagesize" or "page_size" or "take" or "pagenumber" or "page_number") {
                        violations.Add($"{operation.Name.ToUpperInvariant()} {path.Name}: legacy pagination query parameter '{name}' is not allowed; use page/limit or cursor/limit.");
                        continue;
                    }

                    int? expectedMaximum = name?.ToLowerInvariant() switch {
                        "limit" => PaginationPolicy.MaxCollectionSize,
                        "page" => PaginationPolicy.MaxPageNumber,
                        _ => null,
                    };
                    if (expectedMaximum is null) {
                        continue;
                    }

                    if (!parameter.TryGetProperty("schema", out JsonElement schema) ||
                        !schema.TryGetProperty("maximum", out JsonElement maximum) ||
                        !maximum.TryGetInt32(out int actualMaximum) ||
                        actualMaximum > expectedMaximum.Value) {
                        violations.Add(string.Create(
                            CultureInfo.InvariantCulture,
                            $"{operation.Name.ToUpperInvariant()} {path.Name}: query parameter '{name}' must declare maximum <= {expectedMaximum.Value}."));
                    }
                }
            }
        }

        Assert.True(
            violations.Count == 0,
            $"Pagination query parameters must expose safe OpenAPI maximums:{Environment.NewLine}{string.Join(Environment.NewLine, violations)}");
    }

    [RequiresDockerFact]
    public async Task SwaggerJson_AllRequestBodyOperations_DocumentBadRequestAndPayloadTooLarge() {
        HttpClient client = apiFactory.CreateClient();
        HttpResponseMessage response = await client.GetAsync("/swagger/v1/swagger.json");
        response.EnsureSuccessStatusCode();

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        JsonElement paths = json.RootElement.GetProperty("paths");
        var missingResponses = new List<string>();

        foreach (JsonProperty path in paths.EnumerateObject()) {
            foreach (JsonProperty operation in path.Value.EnumerateObject()) {
                if (operation.Value.TryGetProperty("requestBody", out _) &&
                    (!operation.Value.TryGetProperty("responses", out JsonElement responses) ||
                     !responses.TryGetProperty("400", out _) ||
                     !responses.TryGetProperty("413", out _))) {
                    missingResponses.Add($"{operation.Name.ToUpperInvariant()} {path.Name} must document 400 and 413");
                }
            }
        }

        Assert.Empty(missingResponses);
    }

    private static JsonElement GetOpenApiParameter(
        JsonElement paths,
        string path,
        string method,
        string parameterName) =>
        Assert.Single(
            paths[path][method]["parameters"].EnumerateArray(),
            parameter => string.Equals(
                parameter.GetProperty("name").GetString(),
                parameterName,
                StringComparison.Ordinal));
}
