using System.Diagnostics.Metrics;
using FoodDiary.Modules.Users.Contracts.Commands.CleanupDeletedUsers;
using FoodDiary.Mediator;
using FoodDiary.Testing;
using FoodDiary.JobManager.Services;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Tests;

[Collection(nameof(JobsTests))]
[ExcludeFromCodeCoverage]
public sealed class UserCleanupJobTests : IDisposable {
    private static readonly DateTime FixedNow = new(2026, 4, 6, 12, 0, 0, DateTimeKind.Utc);
    private readonly JobExecutionStateTracker _stateTracker = new();

    [Fact]
    public async Task Execute_WhenNoDeletedUsers_RecordsSuccess() {
        var cleanup = new RecordingUserCleanupService(deleted: 0);
        UserCleanupJob job = CreateJob(cleanup);

        await job.Execute();

        JobExecutionStateSnapshot? snapshot = _stateTracker.GetSnapshot("users.cleanup");
        Assert.NotNull(snapshot);
        Assert.NotNull(snapshot.Value.LastSucceededAtUtc);
    }

    [Fact]
    public async Task Execute_WithDeletedUsers_DispatchesOneUseCase() {
        List<long> deletedItems = [];
        using MeterListener listener = JobsTests.CreateJobManagerListener(
            expectedJobName: "users.cleanup",
            onExecution: null,
            onDeletedItems: (value, _) => deletedItems.Add(value));
        var cleanup = new RecordingUserCleanupService(deleted: 3);
        var options = new UserCleanupOptions { BatchSize = 2, RetentionDays = 17 };
        UserCleanupJob job = CreateJob(cleanup, options);

        await job.Execute();

        CleanupDeletedUsersCommand command = Assert.Single(cleanup.Commands);
        Assert.Multiple(
            () => Assert.Equal(FixedNow.AddDays(-17), command.OlderThanUtc),
            () => Assert.Equal(2, command.BatchSize),
            () => Assert.Null(command.ReassignUserId),
            () => Assert.Equal([3L], deletedItems));
    }

    [Fact]
    public async Task Execute_WithReassignUserId_PassesItToService() {
        var reassignId = Guid.NewGuid();
        var cleanup = new RecordingUserCleanupService(deleted: 0);
        var options = new UserCleanupOptions { ReassignUserId = reassignId.ToString() };
        UserCleanupJob job = CreateJob(cleanup, options);

        await job.Execute();

        Assert.Equal(reassignId, Assert.Single(cleanup.Commands).ReassignUserId);
    }

    [Fact]
    public async Task Execute_WithInvalidReassignUserId_PassesNull() {
        var cleanup = new RecordingUserCleanupService(deleted: 0);
        var options = new UserCleanupOptions { ReassignUserId = "not-a-guid" };
        UserCleanupJob job = CreateJob(cleanup, options);

        await job.Execute();

        Assert.Null(Assert.Single(cleanup.Commands).ReassignUserId);
    }

    [Fact]
    public async Task Execute_WhenServiceThrows_RecordsFailure() {
        var cleanup = new ThrowingUserCleanupService();
        UserCleanupJob job = CreateJob(cleanup);

        await Assert.ThrowsAsync<InvalidOperationException>(() => job.Execute());

        JobExecutionStateSnapshot? snapshot = _stateTracker.GetSnapshot("users.cleanup");
        Assert.Equal(1, snapshot!.Value.ConsecutiveFailures);
    }

    private UserCleanupJob CreateJob(
        IRequestHandler<CleanupDeletedUsersCommand, UserCleanupResult> cleanupService,
        UserCleanupOptions? options = null) {
        return new UserCleanupJob(
            RequestTestSender.Create(cleanupService),
            Options.Create(options ?? new UserCleanupOptions()),
            new JobExecutionObserver(new FixedDateTimeProvider(), _stateTracker),
            NullLogger<UserCleanupJob>.Instance);
    }

    public void Dispose() => _stateTracker.Dispose();

    [ExcludeFromCodeCoverage]
    private sealed class RecordingUserCleanupService(int deleted) : IRequestHandler<CleanupDeletedUsersCommand, UserCleanupResult> {
        public List<CleanupDeletedUsersCommand> Commands { get; } = [];

        public Task<UserCleanupResult> Handle(CleanupDeletedUsersCommand request, CancellationToken cancellationToken) {
            Commands.Add(request);
            return Task.FromResult(new UserCleanupResult(deleted, 0, 0));
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class ThrowingUserCleanupService : IRequestHandler<CleanupDeletedUsersCommand, UserCleanupResult> {
        public Task<UserCleanupResult> Handle(CleanupDeletedUsersCommand request, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("DB error");
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedDateTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(FixedNow);
    }
}
