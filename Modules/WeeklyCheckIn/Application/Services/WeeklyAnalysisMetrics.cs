using System.Diagnostics;
using System.Diagnostics.Metrics;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Services;

internal static class WeeklyAnalysisMetrics {
    private static readonly Meter Meter = new("FoodDiary.Application.Ai");
    private static readonly Counter<long> Events = Meter.CreateCounter<long>("fooddiary.ai.weekly.events");
    private static readonly Histogram<double> TrialDelay = Meter.CreateHistogram<double>("fooddiary.ai.weekly.trial.delay", "s");
    private static Snapshot? Latest;
    private static WeeklyAnalysisOptions? Schedule;

    public static void Monitor(WeeklyAnalysisOptions options) => Volatile.Write(ref Schedule, options);

    static WeeklyAnalysisMetrics() {
        Meter.CreateObservableGauge("fooddiary.ai.weekly.enabled", () =>
            Volatile.Read(ref Schedule) is { SchedulerEnabled: true } options && options.IsEnabled(TimeProvider.System.GetUtcNow()) ? 1 : 0);
        Meter.CreateObservableGauge<long>("fooddiary.ai.weekly.reports", () => Volatile.Read(ref Latest)?.Counts ?? []);
        Meter.CreateObservableGauge("fooddiary.ai.weekly.oldest", () => Volatile.Read(ref Latest)?.Oldest ?? 0, "s");
        Meter.CreateObservableGauge("fooddiary.ai.weekly.sampled", () => Volatile.Read(ref Latest)?.Timestamp ?? 0, "s");
    }

    internal sealed record Snapshot(Measurement<long>[] Counts, double Oldest, long Timestamp);

    public static void Record(string outcome) => Events.Add(1, new KeyValuePair<string, object?>("event", outcome));

    private static readonly Counter<long> Operations = Meter.CreateCounter<long>("fooddiary.ai.operations");
    private static readonly Histogram<double> Duration = Meter.CreateHistogram<double>(
        "fooddiary.ai.operation.duration", unit: "ms",
        advice: new InstrumentAdvice<double> {
            HistogramBucketBoundaries = [100, 250, 500, 1000, 2500, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 900000, 3600000, 7200000],
        });

    public static void Settled(string state, WeeklyNutritionAnalysis report, DateTime now) {
        Record(state);
        if (state is "retry" or "cancelled") {
            return;
        }
        if (report.Kind == AnalysisKind.Trial && report.CompletedAtUtc is { } completed) {
            TrialDelay.Record((completed - report.EndUtc).TotalSeconds);
        }
        string outcome = state is "published" ? "success" : report.FailureCode switch {
            "invalid_response" => "schema",
            "quota" => "quota",
            "provider_balance" => "provider_balance",
            "rate_limited" => "rate_limit_exhausted",
            _ => "failure",
        };
        var tags = new TagList {
            { "fooddiary.ai.operation", "weekly_nutrition_analysis" }, { "fooddiary.ai.outcome", outcome },
        };
        Operations.Add(1, tags);
        Duration.Record(Math.Max(0, (now - report.ScheduledAtUtc).TotalMilliseconds), tags);
    }

    public static void Refresh(IReadOnlyList<AnalysisMonitoringRow> rows, DateTime now) =>
        Volatile.Write(ref Latest, Calculate(rows, now));

    internal static Snapshot Calculate(IReadOnlyList<AnalysisMonitoringRow> rows, DateTime now) {
        Dictionary<string, long> counts = new(StringComparer.Ordinal) {
            ["entitled"] = 0,
            ["scheduled"] = 0,
            ["queued"] = 0,
            ["processing"] = 0,
            ["retry"] = 0,
            ["failed"] = 0,
            ["published"] = 0,
            ["viewed"] = 0,
            ["insufficient"] = 0,
            ["linked"] = 0,
            ["cancelled"] = 0,
            ["unassessed"] = 0,
            ["due_0900"] = 0,
            ["ready_0900"] = 0,
            ["assessed_0900"] = 0,
            ["assessed_0915"] = 0,
            ["due_0915"] = 0,
            ["ready_0915"] = 0,
            ["unknown_zone"] = 0,
        };
        double oldest = 0;
        DateTime since = now.AddHours(-48);
        foreach (AnalysisMonitoringRow row in rows) {
            if (row.Status is AnalysisStatus.Pending or AnalysisStatus.Processing or AnalysisStatus.RetryScheduled) {
                if (row.Status == AnalysisStatus.Processing) {
                    counts["processing"]++;
                } else if ((row.Retry ?? row.Scheduled) <= now) {
                    counts["queued"]++;
                }
                if (row.Status == AnalysisStatus.RetryScheduled) {
                    counts["retry"]++;
                }
                oldest = Math.Max(oldest, (now - (row.Retry ?? row.Scheduled)).TotalSeconds);
            }
            if (row.End < since || row.End > now) {
                continue;
            }
            counts["entitled"]++;
            switch (row.Status) {
                case AnalysisStatus.LinkedToTrial: counts["linked"]++; continue;
                case AnalysisStatus.InsufficientData: counts["insufficient"]++; continue;
                case AnalysisStatus.Cancelled: counts["cancelled"]++; continue;
                case AnalysisStatus.Failed: counts["failed"]++; break;
                case AnalysisStatus.Completed: counts["published"]++; break;
            }
            if (row.Viewed) {
                counts["viewed"]++;
            }
            if (!row.Prepared) {
                if (row.Scheduled <= now) {
                    counts["unassessed"]++;
                }
            } else {
                counts["scheduled"]++;
            }
            if (row.Kind == AnalysisKind.Trial) {
                continue;
            }
            if (WeeklyAnalysisPeriod.Week(row.LocalStart, row.Zone) is not { } period) {
                counts["unknown_zone"]++;
                continue;
            }
            DateTime morning = period.MondayAtUtc(9);
            CountDeadline(morning, "0900");
            CountDeadline(morning.AddMinutes(15), "0915");

            void CountDeadline(DateTime deadline, string label) {
                if (deadline > now) {
                    return;
                }
                counts["due_" + label]++;
                if (row.Prepared) {
                    counts["assessed_" + label]++;
                }
                if (row.Completed <= deadline) {
                    counts["ready_" + label]++;
                }
            }
        }
        return new Snapshot([.. counts.Select(pair => new Measurement<long>(pair.Value,
            new KeyValuePair<string, object?>("state", pair.Key)))], oldest, new DateTimeOffset(now).ToUnixTimeSeconds());
    }
}
