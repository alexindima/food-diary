using System.Collections.Concurrent;
using System.Diagnostics.Metrics;
using System.Globalization;
using FoodDiary.Modules.Recipes.Infrastructure.Moderation;

namespace FoodDiary.JobManager.Services;

public sealed class JobManagerHealth : IDisposable {
    internal const string Recognition = "food_recognition";
    internal const string Moderation = "recipe_moderation";
    internal const string Observation = "recipe_observation";

    private readonly Meter _meter;
    private readonly ConcurrentDictionary<string, int> _schedules = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, long> _polls = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, int> _processingStates = new(StringComparer.Ordinal);
    private readonly TimeProvider _clock;
    private volatile bool _ready;

    public JobManagerHealth(TimeProvider clock) {
        _clock = clock;
        _meter = new Meter(new MeterOptions(JobManagerTelemetry.MeterName) { Scope = this });
        _polls[Recognition] = 0;
        _polls[Moderation] = 0;
        _polls[Observation] = 0;
        _processingStates[Recognition] = 1;
        _meter.CreateObservableGauge("fooddiary.job.registration.ready", () => _ready ? 1 : 0);
        _meter.CreateObservableGauge("fooddiary.job.configured_interval", ObserveSchedules, unit: "s");
        _meter.CreateObservableGauge("fooddiary.worker.last_poll_timestamp", ObservePolls, unit: "s");
        _meter.CreateObservableGauge("fooddiary.worker.processing_state", ObserveProcessingStates);
    }

    internal void RecordRegistration() => _ready = true;

    // Zero is an explicit pause. An unrecognised schedule is never interpreted as disabled.
    internal void RecordSchedule(string name, string cron, bool enabled) =>
        _schedules[name] = enabled ? IntervalSeconds(cron) : 0;

    internal void RecordPoll(string name) => _polls[name] = _clock.GetUtcNow().ToUnixTimeSeconds();

    internal void RecordModerationState(string name, RecipeModerationProcessingState state) =>
        _processingStates[name] = state switch {
            RecipeModerationProcessingState.Active => 1,
            RecipeModerationProcessingState.Disabled => 0,
            RecipeModerationProcessingState.Paused => -1,
            _ => throw new ArgumentOutOfRangeException(nameof(state)),
        };

    public void Dispose() => _meter.Dispose();

    private IEnumerable<Measurement<int>> ObserveSchedules() {
        foreach ((string name, int interval) in _schedules) {
            yield return new Measurement<int>(interval, new KeyValuePair<string, object?>("fooddiary.job.name", name));
        }
    }

    private IEnumerable<Measurement<long>> ObservePolls() {
        foreach ((string name, long timestamp) in _polls) {
            yield return new Measurement<long>(timestamp, new KeyValuePair<string, object?>("fooddiary.worker.name", name));
        }
    }

    private IEnumerable<Measurement<int>> ObserveProcessingStates() {
        foreach ((string name, int state) in _processingStates) {
            yield return new Measurement<int>(state, new KeyValuePair<string, object?>("fooddiary.worker.name", name));
        }
    }

    // Hangfire validates cron. Only infer deadlines for the UTC schedules we can bound.
    private static int IntervalSeconds(string cron) {
        string[] parts = cron.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts is not [var minute, var hour, "*", "*", "*"]) {
            return -1;
        }
        if (minute is "*" && hour is "*") {
            return 60;
        }
        if (hour is "*" && minute.StartsWith("*/", StringComparison.Ordinal) &&
            int.TryParse(minute.AsSpan(2), NumberStyles.None, CultureInfo.InvariantCulture, out int step) &&
            step is > 0 and <= 60) {
            return step * 60;
        }
        if (!int.TryParse(minute, NumberStyles.None, CultureInfo.InvariantCulture, out _)) {
            return -1;
        }
        if (hour is "*") {
            return 3600;
        }
        if (hour.StartsWith("*/", StringComparison.Ordinal) &&
            int.TryParse(hour.AsSpan(2), NumberStyles.None, CultureInfo.InvariantCulture, out int hours) &&
            hours is > 0 and <= 24) {
            return hours * 3600;
        }
        return int.TryParse(hour, NumberStyles.None, CultureInfo.InvariantCulture, out _) ? 86400 : -1;
    }
}
