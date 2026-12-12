using FoodDiary.Testing;
using FoodDiary.Mediator;
using Microsoft.Extensions.DependencyInjection;
using FoodDiary.Modules.Dietologist.Application.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.JobManager.Services;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.JobManager.Tests;

[ExcludeFromCodeCoverage]
public sealed class ClientTaskReminderJobTests {
    [Fact]
    public async Task Execute_WhenDisabled_RecordsDisabledWithoutProcessing() {
        var repository = new StubClientTaskRepository();
        JobExecutionStateTracker tracker = new();
        await using ServiceProvider provider = CreateProvider(repository, tracker, enabled: false);
        ClientTaskReminderJob job = provider.GetRequiredService<ClientTaskReminderJob>();

        await job.Execute();

        Assert.False(repository.WasCalled);
        Assert.Null(tracker.GetSnapshot("dietologist.client_task_reminders")?.LastSucceededAtUtc);
    }

    [Fact]
    public async Task Execute_WhenEnabled_ProcessesAndRecordsSuccess() {
        var repository = new StubClientTaskRepository();
        JobExecutionStateTracker tracker = new();
        await using ServiceProvider provider = CreateProvider(repository, tracker, enabled: true);
        ClientTaskReminderJob job = provider.GetRequiredService<ClientTaskReminderJob>();

        await job.Execute();

        Assert.NotNull(tracker.GetSnapshot("dietologist.client_task_reminders")?.LastSucceededAtUtc);
    }

    [Fact]
    public async Task Execute_WhenCanceled_RecordsCancellationAndRethrows() {
        var repository = new StubClientTaskRepository(new OperationCanceledException());
        using var cancellationTokenSource = new CancellationTokenSource();
        await cancellationTokenSource.CancelAsync();
        await using ServiceProvider provider = CreateProvider(repository, new JobExecutionStateTracker(), enabled: true);
        ClientTaskReminderJob job = provider.GetRequiredService<ClientTaskReminderJob>();

        await Assert.ThrowsAsync<OperationCanceledException>(
            () => job.Execute(cancellationTokenSource.Token));
    }

    [Fact]
    public async Task Execute_WhenProcessorFails_RecordsFailureAndRethrows() {
        var repository = new StubClientTaskRepository(new InvalidOperationException("failed"));
        JobExecutionStateTracker tracker = new();
        await using ServiceProvider provider = CreateProvider(repository, tracker, enabled: true);
        ClientTaskReminderJob job = provider.GetRequiredService<ClientTaskReminderJob>();

        InvalidOperationException exception = await Assert.ThrowsAsync<InvalidOperationException>(
            () => job.Execute());

        Assert.Equal("failed", exception.Message);
        Assert.NotNull(tracker.GetSnapshot("dietologist.client_task_reminders")?.LastFailedAtUtc);
    }

    private static ServiceProvider CreateProvider(
        IClientTaskRepository repository,
        JobExecutionStateTracker tracker,
        bool enabled) {
        var services = new ServiceCollection();
        services.AddScoped<ISender>(_ => RequestTestSender.Create(new SendClientTaskRemindersCommandHandler(
            repository, new NullNotificationWriter(), TimeProvider.System)));
        services.AddSingleton<TimeProvider>(TimeProvider.System);
        services.AddSingleton(Options.Create(new ClientTaskReminderOptions { Enabled = enabled }));
        services.AddSingleton(new JobExecutionObserver(TimeProvider.System, tracker));
        services.AddSingleton<ILogger<ClientTaskReminderJob>>(NullLogger<ClientTaskReminderJob>.Instance);
        services.AddTransient<ClientTaskReminderJob>();
        return services.BuildServiceProvider(validateScopes: true);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubClientTaskRepository(Exception? exception = null) : IClientTaskRepository {
        public bool WasCalled { get; private set; }

        public Task<IReadOnlyList<ClientTask>> GetDueForReminderAsync(
            DateTime utcNow,
            DateTime dueBeforeUtc,
            int limit,
            CancellationToken cancellationToken = default) {
            WasCalled = true;
            return exception is null
                ? Task.FromResult<IReadOnlyList<ClientTask>>([])
                : Task.FromException<IReadOnlyList<ClientTask>>(exception);
        }

        public Task<ClientTask> AddAsync(ClientTask task, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<ClientTask?> GetByIdAsync(
            ClientTaskId id,
            bool asTracking = false,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<ClientTaskReadModel>> GetByClientAsync(
            UserId clientUserId,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<ClientTaskReadModel>> GetByDietologistAndClientAsync(
            UserId dietologistUserId,
            UserId clientUserId,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    [ExcludeFromCodeCoverage]
    private sealed class NullNotificationWriter : INotificationWriter {
        public Task AddAsync(
            NotificationRequest request,
            bool sendWebPush = false,
            CancellationToken cancellationToken = default) =>
            Task.CompletedTask;
    }
}
