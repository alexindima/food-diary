using System.Text.RegularExpressions;
using FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs.Requests;

namespace FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs;

// Only a closed diagnostic vocabulary and compiled asset coordinates cross the
// logging boundary. Client-side redaction is not a trust boundary.
internal sealed partial record ClientErrorDiagnostics(string Type, string? Code, string Reason, string? Stack, string? BuildVersion) {
    private const int MaxStackLength = 1024;
    private const int MaxFrames = 8;
    private static readonly string[] ErrorTypes = [
        "TypeError", "ReferenceError", "RangeError", "SyntaxError", "URIError", "EvalError",
        "AggregateError", "DOMException", "AbortError", "NotAllowedError", "SecurityError",
        "QuotaExceededError", "RuntimeError", "Error",
    ];

    public static ClientErrorDiagnostics? FromRequest(ClientTelemetryLogHttpRequest request) {
        if (request.Category is not "client_error" || request.Name is not "global-error") {
            return null;
        }

        string message = FirstLine(request.Message);
        string header = FirstLine(request.Stack);
        string type = ErrorTypes.FirstOrDefault(value => HasType(header, value) || HasType(message, value)) ?? "unknown";
        if (HasType(message, type)) {
            message = message[(type.Length + 1)..].TrimStart();
        }
        Match code = AngularCode().Match(message);
        string? errorCode = code.Success ? code.Value : null;
        string reason = errorCode is not null ? "angular_runtime" : message switch {
            _ when message.StartsWith("Cannot read properties of ", StringComparison.Ordinal) => "property_read",
            _ when message.StartsWith("Cannot set properties of ", StringComparison.Ordinal) => "property_write",
            _ when message.StartsWith("Failed to fetch dynamically imported module", StringComparison.Ordinal) => "dynamic_import",
            _ => "unknown",
        };
        string? build = request.BuildVersion is { Length: 40 } version && version.All(char.IsAsciiHexDigit)
            ? version.ToLowerInvariant() : null;
        return new(type, errorCode, reason, SanitizeStack(request.Stack), build);
    }

    private static bool HasType(string value, string type) => value.StartsWith(type + ":", StringComparison.Ordinal);

    private static string FirstLine(string? value) {
        if (value is null) {
            return string.Empty;
        }
        int end = value.IndexOfAny(['\r', '\n']);
        return value[..(end >= 0 ? Math.Min(end, MaxStackLength) : Math.Min(value.Length, MaxStackLength))].Trim();
    }

    private static string? SanitizeStack(string? value) {
        if (string.IsNullOrEmpty(value)) {
            return null;
        }
        List<string> frames = [];
        foreach (string line in value[..Math.Min(value.Length, MaxStackLength)].Split('\n')) {
            if (line.Contains("file:", StringComparison.OrdinalIgnoreCase) ||
                line.Contains("extension:", StringComparison.OrdinalIgnoreCase)) {
                continue;
            }
            Match frame = CompiledFrame().Match(line.Trim());
            if (!frame.Success) {
                continue;
            }
            frames.Add(frame.Groups["file"].Value + ":" + frame.Groups["line"].Value + ":" + frame.Groups["column"].Value);
            if (frames.Count == MaxFrames) {
                break;
            }
        }
        return frames.Count == 0 ? null : string.Join(" | ", frames);
    }

    [GeneratedRegex(@"^NG[0-9]{4,5}(?=[:\s]|$)", RegexOptions.CultureInvariant, 100)]
    private static partial Regex AngularCode();

    // Angular's production esbuild assets use an eight-character base32 hash.
    // Drop function names, origins, directories, URL suffixes and all other text.
    [GeneratedRegex(@"(?:^|[/\s(@])(?<file>(?:main|chunk|polyfills|scripts)-[A-Z2-7]{8}\.js)(?:[?#][^\r\n]*)?:(?<line>[1-9][0-9]{0,6}):(?<column>[1-9][0-9]{0,8})\)?$", RegexOptions.CultureInvariant, 100)]
    private static partial Regex CompiledFrame();
}
