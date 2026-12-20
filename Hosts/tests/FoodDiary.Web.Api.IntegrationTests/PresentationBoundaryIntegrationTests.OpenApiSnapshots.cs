using System.Text.Json;
using System.Text.Json.Serialization;

namespace FoodDiary.Web.Api.IntegrationTests;

public sealed partial class PresentationBoundaryIntegrationTests {
    internal static string BuildFocusedOpenApiSnapshot(JsonElement root) {
        string[] selectedPaths = [
            "/api/v{version}/auth/register",
            "/api/v{version}/auth/login",
            "/api/v{version}/products",
            "/api/v{version}/products/{id}",
            "/api/v{version}/recipes",
            "/api/v{version}/recipes/{id}",
            "/api/v{version}/statistics",
            "/api/v{version}/users/info",
            "/api/v{version}/users/preferences/appearance",
            "/api/v{version}/users/overview",
            "/api/v{version}/weight-entries",
            "/api/v{version}/waist-entries",
        ];

        JsonElement paths = root.GetProperty("paths");
        EndpointSnapshot[] endpoints = [.. selectedPaths
            .Select(path => CreateEndpointSnapshot(paths, path))
            .OrderBy(endpoint => endpoint.Path, StringComparer.Ordinal)];

        var snapshot = new OpenApiFocusedSnapshot(
            root.GetProperty("openapi").GetString() ?? string.Empty,
            endpoints);

        return JsonSerializer.Serialize(snapshot, IndentedJsonOptions);
    }

    internal static string BuildAuthAdminOpenApiSnapshot(JsonElement root) {
        string[] selectedPaths = [
            "/api/v{version}/auth/register",
            "/api/v{version}/auth/login",
            "/api/v{version}/auth/google",
            "/api/v{version}/auth/email-code/request",
            "/api/v{version}/auth/email-code/login",
            "/api/v{version}/auth/facebook",
            "/api/v{version}/auth/facebook/configuration",
            "/api/v{version}/auth/facebook/status",
            "/api/v{version}/auth/facebook/start",
            "/api/v{version}/auth/facebook/link",
            "/api/v{version}/auth/passkeys",
            "/api/v{version}/auth/passkeys/{id}",
            "/api/v{version}/auth/passkeys/register/options",
            "/api/v{version}/auth/passkeys/register/verify",
            "/api/v{version}/auth/passkeys/login/options",
            "/api/v{version}/auth/passkeys/login/verify",
            "/api/v{version}/auth/refresh",
            "/api/v{version}/auth/restore",
            "/api/v{version}/auth/verify-email",
            "/api/v{version}/auth/verify-email/resend",
            "/api/v{version}/auth/password-reset/request",
            "/api/v{version}/auth/password-reset/confirm",
            "/api/v{version}/auth/admin-sso/start",
            "/api/v{version}/auth/admin-sso/exchange",
            "/api/v{version}/users/password",
            "/api/v{version}/users/password/set",
            "/api/v{version}/admin/dashboard",
            "/api/v{version}/admin/features",
            "/api/v{version}/admin/features/{key}",
            "/api/v{version}/admin/users/{id}/tester",
            "/api/v{version}/admin/users",
            "/api/v{version}/admin/users/impersonation-sessions",
            "/api/v{version}/admin/users/login-events",
            "/api/v{version}/admin/users/login-summary",
            "/api/v{version}/admin/users/{id}",
            "/api/v{version}/admin/users/{id}/impersonation",
            "/api/v{version}/admin/users/{id}/password",
            "/api/v{version}/admin/billing/subscriptions",
            "/api/v{version}/admin/billing/payments",
            "/api/v{version}/admin/billing/webhook-events",
            "/api/v{version}/admin/email-templates",
            "/api/v{version}/admin/email-templates/test",
            "/api/v{version}/admin/email-templates/{key}/{locale}",
            "/api/v{version}/admin/ai-usage/summary",
            "/api/v{version}/admin/meal-plans",
            "/api/v{version}/admin/meal-plans/recipes",
            "/api/v{version}/admin/meal-plans/{id}",
        ];

        JsonElement paths = root.GetProperty("paths");
        EndpointSnapshot[] endpoints = [.. selectedPaths
            .Select(path => CreateEndpointSnapshot(paths, path))
            .OrderBy(endpoint => endpoint.Path, StringComparer.Ordinal)];

        var snapshot = new OpenApiFocusedSnapshot(
            root.GetProperty("openapi").GetString() ?? string.Empty,
            endpoints);

        return JsonSerializer.Serialize(snapshot, IndentedJsonOptions);
    }

    internal static string BuildFullOpenApiSnapshot(JsonElement root) {
        JsonElement paths = root.GetProperty("paths");
        EndpointSnapshot[] endpoints = [.. paths.EnumerateObject()
            .Select(property => CreateEndpointSnapshot(paths, property.Name, includePathParameters: true))
            .OrderBy(endpoint => endpoint.Path, StringComparer.Ordinal)];

        var snapshot = new OpenApiFocusedSnapshot(
            root.GetProperty("openapi").GetString() ?? string.Empty,
            endpoints,
            CreateSchemaSnapshots(root));

        return JsonSerializer.Serialize(snapshot, IndentedJsonOptions);
    }

    private static EndpointSnapshot CreateEndpointSnapshot(
        JsonElement paths,
        string path,
        bool includePathParameters = false) {
        JsonElement pathNode = paths.GetProperty(path);
        OperationSnapshot[] operations = [.. pathNode.EnumerateObject()
            .Select(operation => new OperationSnapshot(
                operation.Name,
                operation.Value.TryGetProperty("requestBody", out _),
                CreateRequestBodySnapshot(operation.Value),
                operation.Value.TryGetProperty("responses", out JsonElement responses)
                    ? [.. responses.EnumerateObject()
                        .Select(response => response.Name)
                        .Order(StringComparer.Ordinal)]
                    : Array.Empty<string>(),
                CreateSuccessResponseSnapshots(operation.Value),
                CreateParameterSnapshots(operation.Value, "query"),
                includePathParameters ? CreateParameterSnapshots(operation.Value, "path") : null,
                CreateParameterSnapshots(operation.Value, "header")))
            .OrderBy(operation => operation.Method, StringComparer.Ordinal)];

        return new EndpointSnapshot(path.ToLowerInvariant(), operations);
    }

    private static IReadOnlyList<OpenApiParameterSnapshot>? CreateParameterSnapshots(
        JsonElement operation,
        string expectedLocation) {
        if (!operation.TryGetProperty("parameters", out JsonElement parameters) || parameters.ValueKind != JsonValueKind.Array) {
            return null;
        }

        OpenApiParameterSnapshot[] snapshots = [.. parameters.EnumerateArray()
            .Where(parameter => parameter.TryGetProperty("in", out JsonElement location) &&
                string.Equals(location.GetString(), expectedLocation, StringComparison.Ordinal))
            .Select(parameter => {
                JsonElement schema = parameter.GetProperty("schema");
                return new OpenApiParameterSnapshot(
                    parameter.GetProperty("name").GetString() ?? string.Empty,
                    parameter.GetProperty("in").GetString() ?? string.Empty,
                    parameter.TryGetProperty("required", out JsonElement required) && required.GetBoolean(),
                    schema.TryGetProperty("type", out JsonElement type) ? type.GetString() ?? string.Empty : string.Empty,
                    schema.TryGetProperty("format", out JsonElement format) ? format.GetString() : null,
                    schema.TryGetProperty("default", out JsonElement defaultValue) ? defaultValue.GetRawText() : null,
                    schema.TryGetProperty("minLength", out JsonElement minLength) ? minLength.GetInt32() : null,
                    schema.TryGetProperty("maxLength", out JsonElement maxLength) ? maxLength.GetInt32() : null,
                    schema.TryGetProperty("minimum", out JsonElement minimum) ? minimum.GetDouble() : null,
                    schema.TryGetProperty("maximum", out JsonElement maximum) ? maximum.GetDouble() : null,
                    schema.TryGetProperty("minItems", out JsonElement minItems) ? minItems.GetInt32() : null,
                    schema.TryGetProperty("maxItems", out JsonElement maxItems) ? maxItems.GetInt32() : null,
                    schema.TryGetProperty("pattern", out JsonElement pattern) ? pattern.GetString() : null,
                    schema.TryGetProperty("enum", out JsonElement enumValues) && enumValues.ValueKind == JsonValueKind.Array
                        ? [.. enumValues.EnumerateArray().Select(static value => value.GetString() ?? value.GetRawText())]
                        : null);
            })
            .OrderBy(parameter => parameter.Location, StringComparer.Ordinal)
            .ThenBy(parameter => parameter.Name, StringComparer.Ordinal)];

        return snapshots.Length == 0 ? null : snapshots;
    }

    private static IReadOnlyList<OpenApiSuccessResponseSnapshot>? CreateSuccessResponseSnapshots(JsonElement operation) {
        if (!operation.TryGetProperty("responses", out JsonElement responses) || responses.ValueKind != JsonValueKind.Object) {
            return null;
        }

        OpenApiSuccessResponseSnapshot[] snapshots = [.. responses.EnumerateObject()
            .Where(static response => response.Name.Length == 3 && response.Name[0] == '2')
            .SelectMany(static response =>
                response.Value.TryGetProperty("content", out JsonElement content) && content.ValueKind == JsonValueKind.Object
                    ? content.EnumerateObject()
                        .Select(mediaType => CreateSuccessResponseSnapshot(response.Name, mediaType, response.Value))
                    : [])
            .OrderBy(static response => response.StatusCode, StringComparer.Ordinal)
            .ThenBy(static response => response.MediaType, StringComparer.Ordinal)];

        return snapshots.Length == 0 ? null : snapshots;
    }

    private static OpenApiSuccessResponseSnapshot CreateSuccessResponseSnapshot(
        string statusCode,
        JsonProperty mediaType,
        JsonElement response) {
        JsonElement schema = mediaType.Value.GetProperty("schema");
        OpenApiSchemaShapeSnapshot shape = CreateSchemaShapeSnapshot(schema);
        return new OpenApiSuccessResponseSnapshot(
            statusCode,
            mediaType.Name,
            shape.Type,
            shape.Format,
            shape.Reference,
            shape.Nullable,
            shape.ItemType,
            shape.ItemFormat,
            shape.ItemReference,
            shape.AdditionalPropertiesType,
            shape.AdditionalPropertiesReference,
            CreateHeaderSnapshots(response));
    }

    private static OpenApiRequestBodySnapshot? CreateRequestBodySnapshot(JsonElement operation) {
        if (!operation.TryGetProperty("requestBody", out JsonElement requestBody) ||
            !requestBody.TryGetProperty("content", out JsonElement content) ||
            content.ValueKind != JsonValueKind.Object) {
            return null;
        }

        OpenApiMediaTypeSnapshot[] mediaTypes = [.. content.EnumerateObject()
            .Select(static mediaType => {
                OpenApiSchemaShapeSnapshot shape = CreateSchemaShapeSnapshot(mediaType.Value.GetProperty("schema"));
                return new OpenApiMediaTypeSnapshot(
                    mediaType.Name,
                    shape.Type,
                    shape.Format,
                    shape.Reference,
                    shape.Nullable,
                    shape.ItemType,
                    shape.ItemFormat,
                    shape.ItemReference,
                    shape.AdditionalPropertiesType,
                    shape.AdditionalPropertiesReference);
            })
            .OrderBy(static mediaType => mediaType.MediaType, StringComparer.Ordinal)];

        return new OpenApiRequestBodySnapshot(
            requestBody.TryGetProperty("required", out JsonElement required) && required.GetBoolean(),
            mediaTypes);
    }

    private static IReadOnlyList<OpenApiHeaderSnapshot>? CreateHeaderSnapshots(JsonElement response) {
        if (!response.TryGetProperty("headers", out JsonElement headers) || headers.ValueKind != JsonValueKind.Object) {
            return null;
        }

        OpenApiHeaderSnapshot[] snapshots = [.. headers.EnumerateObject()
            .Select(static header => {
                JsonElement schema = header.Value.GetProperty("schema");
                return new OpenApiHeaderSnapshot(
                    header.Name,
                    GetSchemaType(schema),
                    schema.TryGetProperty("format", out JsonElement format) ? format.GetString() : null,
                    GetSchemaReference(schema));
            })
            .OrderBy(static header => header.Name, StringComparer.Ordinal)];
        return snapshots.Length == 0 ? null : snapshots;
    }

    private static OpenApiSchemaShapeSnapshot CreateSchemaShapeSnapshot(JsonElement schema) {
        JsonElement items = schema.TryGetProperty("items", out JsonElement itemsNode) ? itemsNode : default;
        JsonElement additionalProperties = schema.TryGetProperty("additionalProperties", out JsonElement additionalPropertiesNode)
            ? additionalPropertiesNode
            : default;
        return new OpenApiSchemaShapeSnapshot(
            GetSchemaType(schema),
            schema.TryGetProperty("format", out JsonElement format) ? format.GetString() : null,
            GetSchemaReference(schema),
            IsNullableSchema(schema),
            items.ValueKind == JsonValueKind.Object ? GetSchemaType(items) : null,
            items.ValueKind == JsonValueKind.Object && items.TryGetProperty("format", out JsonElement itemFormat)
                ? itemFormat.GetString()
                : null,
            items.ValueKind == JsonValueKind.Object ? GetSchemaReference(items) : null,
            additionalProperties.ValueKind == JsonValueKind.Object ? GetSchemaType(additionalProperties) : null,
            additionalProperties.ValueKind == JsonValueKind.Object ? GetSchemaReference(additionalProperties) : null);
    }

    private static bool IsNumericSchema(JsonElement schema) =>
        GetSchemaTypes(schema).Any(static type => type is "integer" or "number");

    private static void AddIncompleteMediaSchemaViolations(
        ICollection<string> violations,
        JsonElement content,
        string owner) {
        if (content.ValueKind != JsonValueKind.Object) {
            violations.Add($"{owner} must document a media-type object.");
            return;
        }

        int mediaTypeCount = 0;
        foreach (JsonProperty mediaType in content.EnumerateObject()) {
            mediaTypeCount++;
            if (!mediaType.Value.TryGetProperty("schema", out JsonElement schema)) {
                violations.Add($"{owner} media type '{mediaType.Name}' must document a schema.");
                continue;
            }

            string? problem = GetIncompleteSchemaProblem(schema);
            if (problem is not null) {
                violations.Add($"{owner} media type '{mediaType.Name}' {problem}");
            }
        }

        if (mediaTypeCount == 0) {
            violations.Add($"{owner} must document at least one media type.");
        }
    }

    private static string? GetIncompleteSchemaProblem(JsonElement schema) {
        if (schema.ValueKind != JsonValueKind.Object) {
            return "must use an object schema.";
        }

        if (GetSchemaReference(schema) is not null) {
            return null;
        }

        bool hasComposition = false;
        foreach (string compositionKeyword in new[] { "allOf", "anyOf", "oneOf" }) {
            if (!schema.TryGetProperty(compositionKeyword, out JsonElement alternatives)) {
                continue;
            }

            hasComposition = true;

            if (alternatives.ValueKind != JsonValueKind.Array || alternatives.GetArrayLength() == 0) {
                return $"must document at least one {compositionKeyword} schema.";
            }

            foreach (JsonElement alternative in alternatives.EnumerateArray()) {
                string? alternativeProblem = GetIncompleteSchemaProblem(alternative);
                if (alternativeProblem is not null) {
                    return $"contains an incomplete {compositionKeyword} alternative that {alternativeProblem}";
                }
            }
        }

        if (hasComposition) {
            return null;
        }

        string[] schemaTypes = GetSchemaTypes(schema);
        if (schemaTypes.Length == 0 ||
            schemaTypes.All(static type => string.Equals(type, "null", StringComparison.Ordinal))) {
            return "must document a type, reference, or composed schema.";
        }

        if (schemaTypes.Contains("array", StringComparer.Ordinal)) {
            if (!schema.TryGetProperty("items", out JsonElement items)) {
                return "must document array items.";
            }

            string? itemProblem = GetIncompleteSchemaProblem(items);
            if (itemProblem is not null) {
                return $"contains incomplete array items that {itemProblem}";
            }
        }

        if (schema.TryGetProperty("additionalProperties", out JsonElement additionalProperties) &&
            additionalProperties.ValueKind == JsonValueKind.Object) {
            string? valueProblem = GetIncompleteSchemaProblem(additionalProperties);
            if (valueProblem is not null) {
                return $"contains incomplete additional properties that {valueProblem}";
            }
        }

        return null;
    }

    private static string[] GetSchemaTypes(JsonElement schema) {
        if (!schema.TryGetProperty("type", out JsonElement type)) {
            return [];
        }

        return type.ValueKind switch {
            JsonValueKind.String => type.GetString() is { } value ? [value] : [],
            JsonValueKind.Array => [.. type.EnumerateArray()
                .Where(static value => value.ValueKind == JsonValueKind.String)
                .Select(static value => value.GetString()!)],
            _ => [],
        };
    }

    private static string? GetSchemaType(JsonElement schema) {
        if (!schema.TryGetProperty("type", out JsonElement type)) {
            return null;
        }

        return type.ValueKind switch {
            JsonValueKind.String => type.GetString(),
            JsonValueKind.Array => string.Join('|', type.EnumerateArray().Select(static value => value.GetString())),
            _ => null,
        };
    }

    private static string? GetSchemaReference(JsonElement schema) {
        if (schema.TryGetProperty("$ref", out JsonElement reference)) {
            return reference.GetString();
        }

        if (!schema.TryGetProperty("allOf", out JsonElement allOf) || allOf.ValueKind != JsonValueKind.Array) {
            return null;
        }

        foreach (JsonElement item in allOf.EnumerateArray()) {
            if (item.TryGetProperty("$ref", out reference)) {
                return reference.GetString();
            }
        }

        return null;
    }

    private static bool IsNullableSchema(JsonElement schema) {
        if (schema.TryGetProperty("nullable", out JsonElement nullable) && nullable.ValueKind == JsonValueKind.True) {
            return true;
        }

        return schema.TryGetProperty("type", out JsonElement type) &&
               type.ValueKind == JsonValueKind.Array &&
               type.EnumerateArray().Any(static value => string.Equals(value.GetString(), "null", StringComparison.Ordinal));
    }

    private static IReadOnlyList<OpenApiSchemaSnapshot>? CreateSchemaSnapshots(JsonElement root) {
        if (!root.TryGetProperty("components", out JsonElement components) ||
            !components.TryGetProperty("schemas", out JsonElement schemas) ||
            schemas.ValueKind != JsonValueKind.Object) {
            return null;
        }

        OpenApiSchemaSnapshot[] snapshots = [.. schemas.EnumerateObject()
            .Select(schema => {
                HashSet<string> required = schema.Value.TryGetProperty("required", out JsonElement requiredNode)
                    ? [with(StringComparer.Ordinal), .. requiredNode.EnumerateArray().Select(item => item.GetString() ?? string.Empty)]
                    : [with(StringComparer.Ordinal)];
                OpenApiSchemaPropertySnapshot[] properties = schema.Value.TryGetProperty(
                    "properties",
                    out JsonElement propertyNodes)
                    ? [.. propertyNodes.EnumerateObject()
                        .Select(property => CreateSchemaPropertySnapshot(
                            property.Name,
                            property.Value,
                            required.Contains(property.Name)))
                        .OrderBy(property => property.Name, StringComparer.Ordinal)]
                    : [];
                return new OpenApiSchemaSnapshot(schema.Name, properties);
            })
            .OrderBy(schema => schema.Name, StringComparer.Ordinal)];

        return snapshots.Length == 0 ? null : snapshots;
    }

    private static OpenApiSchemaPropertySnapshot CreateSchemaPropertySnapshot(
        string name,
        JsonElement property,
        bool required) {
        JsonElement items = property.TryGetProperty("items", out JsonElement itemsNode)
            ? itemsNode
            : default;
        return new OpenApiSchemaPropertySnapshot(
            name,
            required,
            property.TryGetProperty("type", out JsonElement type) ? type.GetString() : null,
            property.TryGetProperty("format", out JsonElement format) ? format.GetString() : null,
            property.TryGetProperty("$ref", out JsonElement reference) ? reference.GetString() : null,
            property.TryGetProperty("nullable", out JsonElement nullable) && nullable.GetBoolean(),
            items.ValueKind == JsonValueKind.Object && items.TryGetProperty("type", out JsonElement itemType)
                ? itemType.GetString()
                : null,
            items.ValueKind == JsonValueKind.Object && items.TryGetProperty("$ref", out JsonElement itemReference)
                ? itemReference.GetString()
                : null,
            property.TryGetProperty("minLength", out JsonElement minLength) ? minLength.GetInt32() : null,
            property.TryGetProperty("maxLength", out JsonElement maxLength) ? maxLength.GetInt32() : null,
            property.TryGetProperty("minimum", out JsonElement minimum) ? minimum.GetDouble() : null,
            property.TryGetProperty("maximum", out JsonElement maximum) ? maximum.GetDouble() : null,
            property.TryGetProperty("minItems", out JsonElement minItems) ? minItems.GetInt32() : null,
            property.TryGetProperty("maxItems", out JsonElement maxItems) ? maxItems.GetInt32() : null,
            property.TryGetProperty("pattern", out JsonElement pattern) ? pattern.GetString() : null);
    }

    [ExcludeFromCodeCoverage]
    private sealed record OpenApiFocusedSnapshot(
        string OpenApi,
        IReadOnlyList<EndpointSnapshot> Endpoints,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<OpenApiSchemaSnapshot>? Schemas = null);

    [ExcludeFromCodeCoverage]
    private sealed record EndpointSnapshot(string Path, IReadOnlyList<OperationSnapshot> Operations);

    [ExcludeFromCodeCoverage]
    private sealed record OperationSnapshot(
        string Method,
        bool HasRequestBody,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] OpenApiRequestBodySnapshot? RequestBody,
        IReadOnlyList<string> ResponseCodes,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<OpenApiSuccessResponseSnapshot>? SuccessResponses,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<OpenApiParameterSnapshot>? QueryParameters,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<OpenApiParameterSnapshot>? PathParameters,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<OpenApiParameterSnapshot>? HeaderParameters);

    [ExcludeFromCodeCoverage]
    private sealed record OpenApiSuccessResponseSnapshot(
        string StatusCode,
        string MediaType,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Type,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Format,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Reference,
        bool Nullable,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ItemType,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ItemFormat,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ItemReference,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? AdditionalPropertiesType,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? AdditionalPropertiesReference,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<OpenApiHeaderSnapshot>? Headers);

    [ExcludeFromCodeCoverage]
    private sealed record OpenApiRequestBodySnapshot(
        bool Required,
        IReadOnlyList<OpenApiMediaTypeSnapshot> Content);

    [ExcludeFromCodeCoverage]
    private sealed record OpenApiMediaTypeSnapshot(
        string MediaType,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Type,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Format,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Reference,
        bool Nullable,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ItemType,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ItemFormat,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ItemReference,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? AdditionalPropertiesType,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? AdditionalPropertiesReference);

    [ExcludeFromCodeCoverage]
    private sealed record OpenApiHeaderSnapshot(
        string Name,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Type,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Format,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Reference);

    [ExcludeFromCodeCoverage]
    private sealed record OpenApiSchemaShapeSnapshot(
        string? Type,
        string? Format,
        string? Reference,
        bool Nullable,
        string? ItemType,
        string? ItemFormat,
        string? ItemReference,
        string? AdditionalPropertiesType,
        string? AdditionalPropertiesReference);

    [ExcludeFromCodeCoverage]
    private sealed record OpenApiParameterSnapshot(
        string Name,
        string Location,
        bool Required,
        string Type,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Format,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Default,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? MinLength,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? MaxLength,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Minimum,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Maximum,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? MinItems,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? MaxItems,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Pattern,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<string>? Enum);

    [ExcludeFromCodeCoverage]
    private sealed record OpenApiSchemaSnapshot(
        string Name,
        IReadOnlyList<OpenApiSchemaPropertySnapshot> Properties);

    [ExcludeFromCodeCoverage]
    private sealed record OpenApiSchemaPropertySnapshot(
        string Name,
        bool Required,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Type,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Format,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Reference,
        bool Nullable,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ItemType,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ItemReference,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? MinLength,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? MaxLength,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Minimum,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Maximum,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? MinItems,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? MaxItems,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Pattern);
}
