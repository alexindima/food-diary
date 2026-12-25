using FoodDiary.Modules.Fasting.Contracts.Telemetry;
using FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs.Requests;
using FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs.Mappings;
using FoodDiary.Mediator;
using FoodDiary.Results;
using Microsoft.Extensions.Logging;
using System.Text.Json;

namespace FoodDiary.Modules.ClientTelemetry.Presentation.Features.Logs;

public sealed class ClientTelemetryHttpProcessor(ISender sender, ILogger<LogsController> logger) {
    public async Task<Result> ProcessAsync(
        ClientTelemetryLogHttpRequest request,
        bool hasAuthenticatedUser,
        CancellationToken cancellationToken) {
        cancellationToken.ThrowIfCancellationRequested();
        Result result = hasAuthenticatedUser && IsFastingTelemetry(request)
            ? await sender.Send(request.ToFastingTelemetryCommand(), cancellationToken)
            : Result.Success();
        LogLevel logLevel = request.Level.ToLowerInvariant() switch {
            "error" => LogLevel.Warning,
            "warning" => LogLevel.Warning,
            _ => LogLevel.Information,
        };

        string? pageRoute = NormalizeTelemetryRoute(request.PageRoute);
        string? metricId = GetWebVitalMetricId(request);
        var error = ClientErrorDiagnostics.FromRequest(request);
        string? buildVersion = error is not null ? error.BuildVersion : NormalizeForLog(request.BuildVersion, 64);
        using IDisposable? scope = logger.BeginScope(new Dictionary<string, object?>(StringComparer.Ordinal) {
            ["ClientTelemetryCategory"] = request.Category,
            ["ClientTelemetryName"] = request.Name,
            ["ClientTelemetryPageRoute"] = pageRoute,
            ["ClientTelemetryMetricId"] = metricId,
            ["ClientTelemetryHttpMethod"] = NormalizeForLog(request.HttpMethod, 16),
            ["ClientTelemetryStatusCode"] = request.StatusCode,
            ["ClientTelemetryOutcome"] = NormalizeForLog(request.Outcome, 32),
            ["ClientTelemetryDurationMs"] = request.DurationMs,
            ["ClientTelemetryValue"] = request.Value,
            ["ClientTelemetryUnit"] = NormalizeForLog(request.Unit, 16),
            ["ClientTelemetryBuildVersion"] = buildVersion,
            ["ClientTelemetryTimestamp"] = request.Timestamp,
            ["ClientTelemetryErrorType"] = error?.Type,
            ["ClientTelemetryErrorCode"] = error?.Code,
            ["ClientTelemetryErrorReason"] = error?.Reason,
            ["ClientTelemetryErrorStack"] = error?.Stack,
        });
        logger.Log(
            logLevel,
            "Client telemetry event {Category}/{Name}. Outcome={Outcome}; StatusCode={StatusCode}; DurationMs={DurationMs}; Value={Value}; Unit={Unit}; PageRoute={PageRoute}; Method={HttpMethod}; BuildVersion={BuildVersion}; MetricId={MetricId}; ErrorType={ErrorType}; ErrorCode={ErrorCode}; ErrorReason={ErrorReason}; ErrorStack={ErrorStack}",
            request.Category,
            request.Name,
            NormalizeForLog(request.Outcome, 32),
            request.StatusCode,
            request.DurationMs,
            request.Value,
            NormalizeForLog(request.Unit, 16),
            pageRoute,
            NormalizeForLog(request.HttpMethod, 16),
            buildVersion,
            metricId,
            error?.Type,
            error?.Code,
            error?.Reason,
            error?.Stack);
        return result;
    }

    private static bool IsFastingTelemetry(ClientTelemetryLogHttpRequest request) =>
        string.Equals(request.Category, "user_action", StringComparison.Ordinal) &&
        FastingTelemetryEventNames.IsSupported(request.Name);

    private static string? GetWebVitalMetricId(ClientTelemetryLogHttpRequest request) {
        if (request.Category is not "web_vital" ||
            request.Details is not { ValueKind: JsonValueKind.Object } details ||
            !details.TryGetProperty("metricId", out JsonElement property) ||
            property.ValueKind is not JsonValueKind.String ||
            property.GetString() is not string value || value.Length > 48) {
            return null;
        }
        // Only the official anonymous web-vitals format is retained. Arbitrary
        // client details, session identifiers and user-supplied IDs stay out of logs.
        string[] parts = value.Split('-');
        return parts.Length == 3 && parts[0].Length > 1 && parts[0][0] == 'v' &&
            parts[0][1..].All(char.IsAsciiDigit) &&
            parts[1].Length == 13 && parts[1].All(char.IsAsciiDigit) &&
            parts[2].Length == 13 && parts[2].All(char.IsAsciiDigit)
            ? value : null;
    }

    private static string? NormalizeTelemetryRoute(string? value) {
        if (string.IsNullOrWhiteSpace(value)) {
            return null;
        }
        int suffix = value.IndexOfAny(['?', '#']);
        string path = suffix >= 0 ? value[..suffix] : value;
        if (Uri.TryCreate(path, UriKind.Absolute, out Uri? absolute) && absolute.Scheme is "http" or "https") {
            path = absolute.AbsolutePath;
        }
        if (path is not ['/', ..]) {
            return "/unknown";
        }
        string[] segments = path.Split('/');
        for (int index = 0; index < segments.Length; index++) {
            int matrix = segments[index].IndexOf(';', StringComparison.Ordinal);
            string segment = matrix >= 0 ? segments[index][..matrix] : segments[index];
            string decoded = Uri.UnescapeDataString(segment);
            segments[index] = Guid.TryParse(decoded, out _) ||
                (decoded.Length > 0 && decoded.All(char.IsAsciiDigit)) || decoded.Contains('@', StringComparison.Ordinal)
                ? ":id" : segment;
        }
        return NormalizeForLog(string.Join('/', segments), 256);
    }

    private static string? NormalizeForLog(string? value, int maxLength) {
        if (string.IsNullOrWhiteSpace(value)) {
            return null;
        }

        string normalized = string.Concat(value
            .Take(maxLength)
            .Select(static character => char.IsControl(character) ? ' ' : character));
        return normalized.Trim();
    }
}
