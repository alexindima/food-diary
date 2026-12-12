using System.Diagnostics.Metrics;
using FoodDiary.JobManager.Services;

namespace FoodDiary.JobManager.Tests;

[ExcludeFromCodeCoverage]
internal sealed class JobHealthReadings {
    public int Ready { get; private set; }
    public Dictionary<string, int> Intervals { get; } = [with(StringComparer.Ordinal)];
    public Dictionary<string, long> Polls { get; } = [with(StringComparer.Ordinal)];
    public Dictionary<string, int> ProcessingStates { get; } = [with(StringComparer.Ordinal)];

    public JobHealthReadings(JobManagerHealth health) {
        using var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, current) => {
            if (ReferenceEquals(instrument.Meter.Scope, health)) {
                current.EnableMeasurementEvents(instrument);
            }
        };
        listener.SetMeasurementEventCallback<int>((instrument, value, tags, _) => {
            if (instrument.Name is "fooddiary.job.registration.ready") {
                Ready = value;
            } else if (instrument.Name is "fooddiary.job.configured_interval") {
                Intervals.Add((string)tags[0].Value!, value);
            } else if (instrument.Name is "fooddiary.worker.processing_state") {
                ProcessingStates.Add((string)tags[0].Value!, value);
            }
        });
        listener.SetMeasurementEventCallback<long>((instrument, value, tags, _) => {
            if (instrument.Name is "fooddiary.worker.last_poll_timestamp") {
                Polls.Add((string)tags[0].Value!, value);
            }
        });
        listener.Start();
        listener.RecordObservableInstruments();
    }
}
