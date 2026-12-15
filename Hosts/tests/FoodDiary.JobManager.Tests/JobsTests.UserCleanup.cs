using System.Diagnostics.Metrics;
using FoodDiary.JobManager.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Commands.CleanupDeletedUsers;
using FoodDiary.Testing;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using NSubstitute;

namespace FoodDiary.JobManager.Tests;

public sealed partial class JobsTests {
    [Theory]
    [InlineData(0, 0, 0, "success")]
    [InlineData(0, 2, 0, "success")]
    [InlineData(2, 1, 3, "partial")]
    [InlineData(0, 1, 1, "partial")]
    [InlineData(0, 0, 2, "failure")]
    public async Task UserCleanupJob_RecordsOneOutcomeAndRetriesOnlyWhenAllFailed(
        int deleted, int skipped, int failed, string expectedOutcome) {
        List<string?> outcomes = [];
        long deletions = 0;
        long failures = 0;
        long processed = 0;
        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "users.cleanup",
            onExecution: (_, tags) => outcomes.Add(GetTagValue(tags, "fooddiary.job.outcome")),
            onDeletedItems: (count, _) => deletions += count,
            onProcessedItems: (count, _) => processed += count,
            onFailedItems: (count, _) => failures += count);
        IRequestHandler<CleanupDeletedUsersCommand, UserCleanupResult> handler = Substitute.For<IRequestHandler<CleanupDeletedUsersCommand, UserCleanupResult>>();
        handler.Handle(Arg.Any<CleanupDeletedUsersCommand>(), Arg.Any<CancellationToken>())
            .Returns(new UserCleanupResult(deleted, skipped, failed));
        using var tracker = new JobExecutionStateTracker();
        var job = new UserCleanupJob(RequestTestSender.Create(handler), Options.Create(new UserCleanupOptions()),
            new JobExecutionObserver(TimeProvider.System, tracker), NullLogger<UserCleanupJob>.Instance);

        if (expectedOutcome is "failure") {
            await Assert.ThrowsAsync<InvalidOperationException>(() => job.Execute());
        } else {
            await job.Execute();
        }

        JobExecutionStateSnapshot? snapshot = tracker.GetSnapshot("users.cleanup");
        Assert.NotNull(snapshot);
        Assert.Equal(expectedOutcome, Assert.Single(outcomes));
        Assert.Equal(deleted, deletions);
        Assert.Equal(deleted + skipped, processed);
        Assert.Equal(failed, failures);
        Assert.Equal(failed > 0 ? 1 : 0, snapshot.Value.ConsecutiveFailures);
        Assert.Equal(failed == 0, snapshot.Value.LastSucceededAtUtc.HasValue);
        Assert.Equal(failed > 0, snapshot.Value.LastFailedAtUtc.HasValue);
    }

    [Fact]
    public async Task UserCleanupJob_RecordsFailureMetric_AndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "users.cleanup",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onDuration: (value, _) => duration = value);

        var cleanupService = new ThrowingUserCleanupService();
        IOptions<UserCleanupOptions> options = Options.Create(new UserCleanupOptions { BatchSize = 10, RetentionDays = 30 });
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new UserCleanupJob(
            RequestTestSender.Create(cleanupService),
            options,
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<UserCleanupJob>.Instance);

        await Assert.ThrowsAsync<InvalidOperationException>(() => job.Execute());
        Assert.Equal(1, executionCount);
        Assert.Equal("failure", outcome);
        Assert.NotNull(duration);
        Assert.True(duration >= 0);
        Assert.Equal(1, tracker.GetSnapshot("users.cleanup")?.ConsecutiveFailures);
        Assert.Equal(now, tracker.GetSnapshot("users.cleanup")?.LastFailedAtUtc);
    }

    [Fact]
    public async Task UserCleanupJob_WithInvalidReassignUserId_PassesNull() {
        var cleanupService = new RecordingUserCleanupService([0]);
        IOptions<UserCleanupOptions> options = Options.Create(new UserCleanupOptions {
            BatchSize = 10,
            RetentionDays = 30,
            ReassignUserId = "not-a-guid",
        });
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var job = new UserCleanupJob(
            RequestTestSender.Create(cleanupService),
            options,
            new JobExecutionObserver(new FixedDateTimeProvider(now), new JobExecutionStateTracker()),
            NullLogger<UserCleanupJob>.Instance);

        await job.Execute();

        Assert.Single(cleanupService.ReassignUserIds);
        Assert.Null(cleanupService.ReassignUserIds[0]);
        Assert.Equal(now.AddDays(-30), cleanupService.OlderThanValues[0]);
    }

    [Fact]
    public async Task UserCleanupJob_WithValidReassignUserId_PassesParsedGuid() {
        var expectedId = Guid.NewGuid();
        var cleanupService = new RecordingUserCleanupService([0]);
        IOptions<UserCleanupOptions> options = Options.Create(new UserCleanupOptions {
            BatchSize = 10,
            RetentionDays = 30,
            ReassignUserId = expectedId.ToString(),
        });
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var job = new UserCleanupJob(
            RequestTestSender.Create(cleanupService),
            options,
            new JobExecutionObserver(new FixedDateTimeProvider(now), new JobExecutionStateTracker()),
            NullLogger<UserCleanupJob>.Instance);

        await job.Execute();

        Assert.Single(cleanupService.ReassignUserIds);
        Assert.Equal(expectedId, cleanupService.ReassignUserIds[0]);
    }

    [Fact]
    public async Task UserCleanupJob_WithNonPositiveBatchAndRetention_UsesDefaults() {
        var cleanupService = new RecordingUserCleanupService([1, 0]);
        IOptions<UserCleanupOptions> options = Options.Create(new UserCleanupOptions {
            BatchSize = 0,
            RetentionDays = 0,
        });
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var job = new UserCleanupJob(
            RequestTestSender.Create(cleanupService),
            options,
            new JobExecutionObserver(new FixedDateTimeProvider(now), new JobExecutionStateTracker()),
            NullLogger<UserCleanupJob>.Instance);

        await job.Execute();

        Assert.Equal([1], cleanupService.BatchSizes);
        Assert.Equal(now.AddDays(-30), cleanupService.OlderThanValues[0]);
    }

    [Fact]
    public async Task UserCleanupJob_WhenCanceledBeforeWork_RecordsCanceledMetricAndRethrows() {
        long? executionCount = null;
        string? outcome = null;
        double? duration = null;

        using MeterListener listener = CreateJobManagerListener(
            expectedJobName: "users.cleanup",
            onExecution: (value, tags) => {
                executionCount = value;
                outcome = GetTagValue(tags, "fooddiary.job.outcome");
            },
            onDeletedItems: null,
            onDuration: (value, _) => duration = value);

        var cleanupService = new RecordingUserCleanupService([1]);
        var now = new DateTime(2026, 2, 23, 12, 0, 0, DateTimeKind.Utc);
        var tracker = new JobExecutionStateTracker();
        var job = new UserCleanupJob(
            RequestTestSender.Create(cleanupService),
            Options.Create(new UserCleanupOptions { BatchSize = 1, RetentionDays = 30 }),
            new JobExecutionObserver(new FixedDateTimeProvider(now), tracker),
            NullLogger<UserCleanupJob>.Instance);
        using var cts = new CancellationTokenSource();
        await cts.CancelAsync();

        await Assert.ThrowsAsync<OperationCanceledException>(() => job.Execute(cts.Token));

        Assert.Equal(1, executionCount);
        Assert.Equal("canceled", outcome);
        Assert.NotNull(duration);
        Assert.Empty(cleanupService.BatchSizes);
        JobExecutionStateSnapshot? snapshot = tracker.GetSnapshot("users.cleanup");
        Assert.NotNull(snapshot);
        Assert.Equal(now, snapshot.Value.LastStartedAtUtc);
        Assert.Null(snapshot.Value.LastSucceededAtUtc);
        Assert.Null(snapshot.Value.LastFailedAtUtc);
        Assert.Equal(0, snapshot.Value.ConsecutiveFailures);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingUserCleanupService(IEnumerable<int> results) : IRequestHandler<CleanupDeletedUsersCommand, UserCleanupResult> {
        private readonly Queue<int> _results = new(results);

        public List<int> BatchSizes { get; } = [];
        public List<DateTime> OlderThanValues { get; } = [];
        public List<Guid?> ReassignUserIds { get; } = [];

        public Task<UserCleanupResult> Handle(CleanupDeletedUsersCommand request, CancellationToken cancellationToken) {
            OlderThanValues.Add(request.OlderThanUtc);
            BatchSizes.Add(request.BatchSize);
            ReassignUserIds.Add(request.ReassignUserId);
            int value = _results.Count > 0 ? _results.Dequeue() : 0;
            return Task.FromResult(new UserCleanupResult(value, 0, 0));
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingUserCleanupService : IRequestHandler<CleanupDeletedUsersCommand, UserCleanupResult> {
        public Task<UserCleanupResult> Handle(CleanupDeletedUsersCommand request, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("cleanup failed");
    }
}
