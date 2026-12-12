using System.Net;
using System.Text.Json;
using FoodDiary.Integrations.Http.Http;

namespace FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;

internal readonly record struct OpenAiErrorMetadata(string Summary, string? Code) {
    private const int MaximumDiagnosticTokenLength = 64;

    // A fallback is another paid POST. Only definitive model refusals can authorize one.
    public bool IsModelRejection(HttpStatusCode status) => (status, Code) is
        (HttpStatusCode.BadRequest, "model_not_found" or "unsupported_model") or
        (HttpStatusCode.NotFound, "model_not_found");

    public static OpenAiErrorMetadata Read(string responseBody) {
        if (string.IsNullOrWhiteSpace(responseBody)) {
            return new("empty", Code: null);
        }

        try {
            using var document = JsonDocument.Parse(responseBody, new JsonDocumentOptions {
                MaxDepth = BoundedHttpContentReader.DefaultJsonMaxDepth,
                AllowDuplicateProperties = false,
            });
            JsonElement root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("error", out JsonElement error) ||
                error.ValueKind == JsonValueKind.Null) {
                return new("response_metadata_unavailable", Code: null);
            }
            if (error.ValueKind != JsonValueKind.Object) {
                return new("provider_error", Code: null);
            }

            string? type = ReadDiagnosticToken(error, "type");
            string? code = ReadDiagnosticToken(error, "code");
            string summary = (type, code) switch {
                (not null, not null) => $"type={type}, code={code}",
                (not null, null) => $"type={type}",
                (null, not null) => $"code={code}",
                _ => "provider_error",
            };
            return new(summary, code);
        } catch (JsonException) {
            return new("response_metadata_unavailable", Code: null);
        }
    }

    private static string? ReadDiagnosticToken(JsonElement error, string field) {
        if (!error.TryGetProperty(field, out JsonElement value) || value.ValueKind != JsonValueKind.String ||
            value.GetString() is not { Length: > 0 and <= MaximumDiagnosticTokenLength } token ||
            token.Any(static character => !char.IsLetterOrDigit(character) && character is not ('_' or '-' or '.'))) {
            return null;
        }
        return token;
    }
}
