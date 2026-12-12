using System.Diagnostics.Metrics;
using System.Reflection;
using FoodDiary.JobManager.Services;
using Hangfire;

namespace FoodDiary.JobManager.Tests;

// MeterListener observes users.cleanup across both job test classes in this process.
[Collection(nameof(JobsTests))]
[ExcludeFromCodeCoverage]
public sealed partial class JobsTests {
    private const string JobManagerMeterName = "FoodDiary.JobManager";

    [Fact]
    public void CleanupJobs_DeclareExpectedRetryAndConcurrencyPolicy() {
        MethodInfo? imageMethod = typeof(ImageCleanupJob).GetMethod(nameof(ImageCleanupJob.Execute));
        MethodInfo? billingRenewalMethod = typeof(BillingRenewalJob).GetMethod(nameof(BillingRenewalJob.Execute));
        MethodInfo? fastingNotificationMethod = typeof(FastingNotificationJob).GetMethod(nameof(FastingNotificationJob.Execute));
        MethodInfo? imageObjectDeletionOutboxMethod = typeof(ImageObjectDeletionOutboxJob).GetMethod(nameof(ImageObjectDeletionOutboxJob.Execute));
        MethodInfo? emailOutboxMethod = typeof(EmailOutboxJob).GetMethod(nameof(EmailOutboxJob.Execute));
        MethodInfo? notificationWebPushOutboxMethod = typeof(NotificationWebPushOutboxJob).GetMethod(nameof(NotificationWebPushOutboxJob.Execute));
        MethodInfo? notificationMethod = typeof(NotificationCleanupJob).GetMethod(nameof(NotificationCleanupJob.Execute));
        MethodInfo? userLoginEventCleanupMethod = typeof(UserLoginEventCleanupJob).GetMethod(nameof(UserLoginEventCleanupJob.Execute));
        MethodInfo? marketingAttributionCleanupMethod = typeof(MarketingAttributionCleanupJob).GetMethod(nameof(MarketingAttributionCleanupJob.Execute));
        MethodInfo? fastingTelemetryCleanupMethod = typeof(FastingTelemetryCleanupJob).GetMethod(nameof(FastingTelemetryCleanupJob.Execute));
        MethodInfo? userMethod = typeof(UserCleanupJob).GetMethod(nameof(UserCleanupJob.Execute));

        Assert.NotNull(imageMethod);
        Assert.NotNull(billingRenewalMethod);
        Assert.NotNull(fastingNotificationMethod);
        Assert.NotNull(imageObjectDeletionOutboxMethod);
        Assert.NotNull(emailOutboxMethod);
        Assert.NotNull(notificationWebPushOutboxMethod);
        Assert.NotNull(notificationMethod);
        Assert.NotNull(userLoginEventCleanupMethod);
        Assert.NotNull(marketingAttributionCleanupMethod);
        Assert.NotNull(fastingTelemetryCleanupMethod);
        Assert.NotNull(userMethod);

        AssertExecutionPolicy(imageMethod!);
        AssertExecutionPolicy(billingRenewalMethod!);
        AssertExecutionPolicy(fastingNotificationMethod!);
        AssertExecutionPolicy(imageObjectDeletionOutboxMethod!);
        AssertExecutionPolicy(emailOutboxMethod!);
        AssertExecutionPolicy(notificationWebPushOutboxMethod!);
        AssertExecutionPolicy(notificationMethod!);
        AssertExecutionPolicy(userLoginEventCleanupMethod!);
        AssertExecutionPolicy(marketingAttributionCleanupMethod!);
        AssertExecutionPolicy(fastingTelemetryCleanupMethod!);
        AssertExecutionPolicy(userMethod!);
        AssertCancellationTokenParameter(imageMethod!);
        AssertCancellationTokenParameter(billingRenewalMethod!);
        AssertCancellationTokenParameter(fastingNotificationMethod!);
        AssertCancellationTokenParameter(notificationMethod!);
        AssertCancellationTokenParameter(userLoginEventCleanupMethod!);
        AssertCancellationTokenParameter(marketingAttributionCleanupMethod!);
        AssertCancellationTokenParameter(fastingTelemetryCleanupMethod!);
        AssertCancellationTokenParameter(userMethod!);
    }

    private static void AssertCancellationTokenParameter(MethodInfo method) {
        ParameterInfo parameter = Assert.Single(method.GetParameters());

        Assert.Equal(typeof(CancellationToken), parameter.ParameterType);
        Assert.True(parameter.HasDefaultValue);
    }

    private static void AssertExecutionPolicy(MethodInfo method) {
        AutomaticRetryAttribute? retry = method.GetCustomAttributes(typeof(AutomaticRetryAttribute), inherit: false)
            .Cast<AutomaticRetryAttribute>()
            .SingleOrDefault();
        DisableConcurrentExecutionAttribute? concurrency = method.GetCustomAttributes(typeof(DisableConcurrentExecutionAttribute), inherit: false)
            .Cast<DisableConcurrentExecutionAttribute>()
            .SingleOrDefault();

        Assert.NotNull(retry);
        Assert.NotNull(concurrency);
        Assert.Equal(RecurringJobExecutionPolicy.CleanupRetryAttempts, retry!.Attempts);
        Assert.Equal(AttemptsExceededAction.Fail, retry.OnAttemptsExceeded);
        Assert.Equal(RecurringJobExecutionPolicy.CleanupConcurrencyTimeoutSeconds, concurrency!.TimeoutSec);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedDateTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow);
    }

    private static async Task AssertDisabledOutboxMetricsAsync(string jobName, Func<CancellationToken, Task> execute) {
        List<(long Value, string? Outcome)> executions = [];
        List<long> processedItems = [];
        List<double> durations = [];
        using MeterListener listener = CreateJobManagerListener(
            jobName,
            onExecution: (value, tags) => executions.Add((value, GetTagValue(tags, "fooddiary.job.outcome"))),
            onDeletedItems: null,
            onProcessedItems: (value, _) => processedItems.Add(value),
            onDuration: (value, _) => durations.Add(value));

        await execute(CancellationToken.None);

        (long count, string? outcome) = Assert.Single(executions);
        double duration = Assert.Single(durations);
        Assert.Multiple(
            () => Assert.Equal(1, count),
            () => Assert.Equal("disabled", outcome),
            () => Assert.Empty(processedItems),
            () => Assert.True(duration >= 0));
    }

    internal static MeterListener CreateJobManagerListener(
        string expectedJobName,
        Action<long, ReadOnlySpan<KeyValuePair<string, object?>>>? onExecution,
        Action<long, ReadOnlySpan<KeyValuePair<string, object?>>>? onDeletedItems,
        Action<long, ReadOnlySpan<KeyValuePair<string, object?>>>? onProcessedItems = null,
        Action<double, ReadOnlySpan<KeyValuePair<string, object?>>>? onDuration = null,
        Action<long, ReadOnlySpan<KeyValuePair<string, object?>>>? onFailedItems = null) {
        var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, meterListener) => {
            if (!string.Equals(instrument.Meter.Name, JobManagerMeterName, StringComparison.Ordinal)) {
                return;
            }

            if (instrument.Name is "fooddiary.job.execution.events" or "fooddiary.job.deleted_items" or "fooddiary.job.processed_items"
                or "fooddiary.job.failed_items" or "fooddiary.job.execution.duration") {
                meterListener.EnableMeasurementEvents(instrument);
            }
        };
        listener.SetMeasurementEventCallback<long>((instrument, value, tags, _) => {
            if (!string.Equals(GetTagValue(tags, "fooddiary.job.name"), expectedJobName, StringComparison.Ordinal)) {
                return;
            }

            if (string.Equals(instrument.Name, "fooddiary.job.execution.events", StringComparison.Ordinal)) {
                onExecution?.Invoke(value, tags);
            } else if (string.Equals(instrument.Name, "fooddiary.job.deleted_items", StringComparison.Ordinal)) {
                onDeletedItems?.Invoke(value, tags);
            } else if (string.Equals(instrument.Name, "fooddiary.job.processed_items", StringComparison.Ordinal)) {
                onProcessedItems?.Invoke(value, tags);
            } else if (string.Equals(instrument.Name, "fooddiary.job.failed_items", StringComparison.Ordinal)) {
                onFailedItems?.Invoke(value, tags);
            }
        });
        listener.SetMeasurementEventCallback<double>((instrument, value, tags, _) => {
            if (!string.Equals(GetTagValue(tags, "fooddiary.job.name"), expectedJobName, StringComparison.Ordinal)) {
                return;
            }

            if (string.Equals(instrument.Name, "fooddiary.job.execution.duration", StringComparison.Ordinal)) {
                onDuration?.Invoke(value, tags);
            }
        });
        listener.Start();
        return listener;
    }

    private static string? GetTagValue(ReadOnlySpan<KeyValuePair<string, object?>> tags, string key) {
        foreach (KeyValuePair<string, object?> tag in tags) {
            if (string.Equals(tag.Key, key, StringComparison.Ordinal)) {
                return tag.Value?.ToString();
            }
        }

        return null;
    }
}
