using System.Diagnostics;
using System.Diagnostics.Metrics;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;

namespace FoodDiary.Modules.Ai.Application.Services;

internal static class ApplicationAiTelemetry {
    public const string MeterName = "FoodDiary.Application.Ai";

    private static readonly Meter Meter = new(MeterName);

    private static readonly Counter<long> Operations = Meter.CreateCounter<long>("fooddiary.ai.operations");
    private static readonly Histogram<double> Duration = Meter.CreateHistogram<double>(
        "fooddiary.ai.operation.duration", unit: "ms",
        advice: new InstrumentAdvice<double> {
            HistogramBucketBoundaries = [100, 250, 500, 1000, 2500, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 900000, 3600000, 7200000],
        });

    public static IDisposable Begin(string operation) => new Measurement(operation);

    private sealed class Measurement(string operation) : IDisposable {
        private readonly long _start = Stopwatch.GetTimestamp();
        private readonly AiOperationContext _context = new();
        private bool _finished;

        public void Dispose() {
            if (_finished) {
                return;
            }
            _finished = true;
            _context.Dispose();
            var tags = new TagList {
                { "fooddiary.ai.operation", operation }, { "fooddiary.ai.outcome", _context.Outcome },
            };
            Operations.Add(1, tags);
            Duration.Record(Stopwatch.GetElapsedTime(_start).TotalMilliseconds, tags);
        }
    }

    public static readonly Counter<long> QuotaRejectionCounter = Meter.CreateCounter<long>(
        "fooddiary.ai.quota_rejections");

    public static readonly Counter<long> QuotaReservationCounter = Meter.CreateCounter<long>(
        "fooddiary.ai.quota_reservations");

    public static readonly Counter<long> QuotaReconciliationCounter = Meter.CreateCounter<long>(
        "fooddiary.ai.quota_reconciliations");

    public static void RecordQuotaRejection(string operation) {
        QuotaRejectionCounter.Add(
            1,
            new KeyValuePair<string, object?>("fooddiary.ai.operation", operation));
    }

    public static void RecordQuotaReservation(string operation, AiQuotaReservationStatus status) {
        QuotaReservationCounter.Add(
            1,
            new KeyValuePair<string, object?>("fooddiary.ai.operation", operation),
            new KeyValuePair<string, object?>("fooddiary.ai.reservation_status", status.ToString().ToLowerInvariant()));
    }

    public static void RecordQuotaReconciliation(string operation, string usageKind) {
        QuotaReconciliationCounter.Add(
            1,
            new KeyValuePair<string, object?>("fooddiary.ai.operation", operation),
            new KeyValuePair<string, object?>("fooddiary.ai.usage_kind", usageKind));
    }
}
