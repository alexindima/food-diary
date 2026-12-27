using System.Diagnostics.Metrics;

namespace FoodDiary.Integrations.Http.Services;

internal static class IntegrationsTelemetry {
    public const string MeterName = "FoodDiary.Integrations";

    private static readonly Meter Meter = new(MeterName);

    public static readonly Counter<long> AiRequestCounter = Meter.CreateCounter<long>(
        "fooddiary.ai.requests");

    public static readonly Counter<long> AiHttpAttempts = Meter.CreateCounter<long>("fooddiary.ai.http.attempts");
    public static readonly Histogram<double> AiHttpDuration = Meter.CreateHistogram<double>(
        "fooddiary.ai.http.duration", unit: "ms",
        advice: new InstrumentAdvice<double> {
            HistogramBucketBoundaries = [100, 250, 500, 1000, 2500, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 900000, 3600000, 7200000],
        });

    public static readonly Counter<long> AiFallbackCounter = Meter.CreateCounter<long>(
        "fooddiary.ai.fallbacks");

    public static readonly Histogram<double> AiRequestDuration = Meter.CreateHistogram<double>(
        "fooddiary.ai.request.duration", unit: "ms",
        advice: new InstrumentAdvice<double> {
            HistogramBucketBoundaries = [100, 250, 500, 1000, 2500, 5000, 10000, 15000, 30000, 60000, 120000],
        });

    public static readonly Counter<long> AiTokenCounter = Meter.CreateCounter<long>(
        "fooddiary.ai.tokens");

    public static readonly Counter<long> StorageOperationCounter = Meter.CreateCounter<long>(
        "fooddiary.storage.operations");

    public static readonly Counter<long> ExternalProviderRequestCounter = Meter.CreateCounter<long>(
        "fooddiary.external_provider.requests");

    public static readonly Counter<long> ExternalProviderRejectionCounter = Meter.CreateCounter<long>(
        "fooddiary.external_provider.rejections");

    public static readonly Histogram<double> ExternalProviderDuration = Meter.CreateHistogram<double>(
        "fooddiary.external_provider.duration",
        unit: "ms");

    public static void RecordStorageOperation(string operation, string outcome, string? errorType = null) {
        StorageOperationCounter.Add(
            1,
            new KeyValuePair<string, object?>("fooddiary.storage.operation", operation),
            new KeyValuePair<string, object?>("fooddiary.storage.outcome", outcome),
            new KeyValuePair<string, object?>("error.type", errorType));
    }

    public static void RecordExternalProviderRequest(
        string provider,
        string operation,
        string outcome,
        double durationMs,
        string? errorType = null) {
        KeyValuePair<string, object?>[] tags = [
            new("fooddiary.external_provider", provider),
            new("fooddiary.external_provider.operation", operation),
            new("fooddiary.external_provider.outcome", outcome),
            new("error.type", errorType),
        ];

        ExternalProviderRequestCounter.Add(1, tags);
        ExternalProviderDuration.Record(durationMs, tags);
    }

    public static void RecordExternalProviderRejection(
        string provider,
        string operation,
        string reason,
        string fallback) {
        ExternalProviderRejectionCounter.Add(
            1,
            new KeyValuePair<string, object?>("fooddiary.external_provider", provider),
            new KeyValuePair<string, object?>("fooddiary.external_provider.operation", operation),
            new KeyValuePair<string, object?>("fooddiary.external_provider.rejection_reason", reason),
            new KeyValuePair<string, object?>("fooddiary.external_provider.fallback", fallback));
    }
}
