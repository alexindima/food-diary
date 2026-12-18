using FoodDiary.JobManager.Services;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Application.Runtime;
using FoodDiary.Mediator;
using FoodDiary.Modules.Dietologist.Application;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Contracts.Commands.SendClientTaskReminders;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.Extensions.DependencyInjection;
using NSubstitute;

namespace FoodDiary.JobManager.Tests;

[ExcludeFromCodeCoverage]
public sealed class ClientTaskReminderTransactionTests {
    [Fact]
    public async Task Send_CommitsNotificationAndReminderMarkThroughRuntimePipeline() {
        DateTime now = DateTime.UtcNow;
        var task = ClientTask.Create(UserId.New(), UserId.New(), "Reminder", details: null, dueAtUtc: now.AddHours(1),
            invitationId: DietologistInvitationId.New());
        IClientTaskReminderRepository tasks = Substitute.For<IClientTaskReminderRepository>();
        tasks.GetDueForReminderAsync(Arg.Any<DateTime>(), Arg.Any<DateTime>(), limit: 100, Arg.Any<CancellationToken>())
            .Returns([task]);
        INotificationWriter notifications = Substitute.For<INotificationWriter>();
        IUnitOfWork unitOfWork = Substitute.For<IUnitOfWork>();
        unitOfWork.HasPendingChanges.Returns(returnThis: true);
        bool notificationStaged = false;
        notifications.AddAsync(Arg.Any<NotificationRequest>(), sendWebPush: false, Arg.Any<CancellationToken>())
            .Returns(_ => { notificationStaged = true; return Task.CompletedTask; });
        unitOfWork.SaveChangesAsync(Arg.Any<CancellationToken>()).Returns(_ => {
            Assert.True(notificationStaged);
            Assert.NotNull(task.DueReminderSentAtUtc);
            return Task.CompletedTask;
        });
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddApplicationRuntime();
        services.AddDietologistApplication();
        AddAtomicExecutor(services);
        services.AddScoped(_ => tasks);
        services.AddScoped(_ => notifications);
        services.AddScoped(_ => unitOfWork);
        await using ServiceProvider provider = services.BuildServiceProvider();
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        using var cancellation = new CancellationTokenSource();

        int count = await scope.ServiceProvider.GetRequiredService<ISender>()
            .Send(new SendClientTaskRemindersCommand(), cancellation.Token);

        Assert.Equal(1, count);
        await unitOfWork.Received(1).SaveChangesAsync(cancellation.Token);
    }

    [Fact]
    public async Task Execute_DrainsMoreThanTwoPagesWithIndependentCommitsAndOneDeadlineCutoff() {
        var started = new DateTime(2026, 12, 7, 9, 0, 0, DateTimeKind.Utc);
        var clock = new MutableClock(started);
        ClientTask[] pending = [.. Enumerable.Range(0, 201).Select(_ =>
            ClientTask.Create(UserId.New(), UserId.New(), "Due soon", details: null, dueAtUtc: started.AddMinutes(30),
                invitationId: DietologistInvitationId.New()))];
        var commits = new List<int>();
        var writers = new List<INotificationWriter>();
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddApplicationRuntime();
        services.AddDietologistApplication();
        AddAtomicExecutor(services);
        services.AddSingleton<TimeProvider>(clock);
        services.AddScoped(_ => {
            IClientTaskReminderRepository tasks = Substitute.For<IClientTaskReminderRepository>();
            tasks.GetDueForReminderAsync(Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<int>(), Arg.Any<CancellationToken>())
                .Returns(call => {
                    DateTime cutoff = call.ArgAt<DateTime>(0);
                    Assert.Equal(started, cutoff);
                    Assert.Equal(100, call.ArgAt<int>(2));
                    return Task.FromResult<IReadOnlyList<ClientTask>>([.. pending
                        .Where(task => task.DueReminderSentAtUtc == null && task.DueAtUtc >= cutoff)
                        .Take(call.ArgAt<int>(2))]);
                });
            return tasks;
        });
        services.AddScoped(_ => {
            INotificationWriter writer = Substitute.For<INotificationWriter>();
            writers.Add(writer);
            return writer;
        });
        services.AddScoped(provider => {
            INotificationWriter writer = provider.GetRequiredService<INotificationWriter>();
            IUnitOfWork unit = Substitute.For<IUnitOfWork>();
            unit.HasPendingChanges.Returns(_ => writer.ReceivedCalls().Any());
            unit.SaveChangesAsync(Arg.Any<CancellationToken>()).Returns(_ => {
                commits.Add(writer.ReceivedCalls().Count());
                clock.Now = started.AddHours(1);
                return Task.CompletedTask;
            });
            return unit;
        });
        await using ServiceProvider provider = services.BuildServiceProvider(validateScopes: true);
        var job = new ClientTaskReminderJob(provider.GetRequiredService<IServiceScopeFactory>(), clock,
            Options.Create(new ClientTaskReminderOptions()), new JobExecutionObserver(clock, new JobExecutionStateTracker()),
            NullLogger<ClientTaskReminderJob>.Instance);

        await job.Execute();

        Assert.Equal([100, 100, 1], commits);
        Assert.Equal(3, writers.Count);
        Assert.All(pending, task => Assert.Equal(started, task.DueReminderSentAtUtc));
    }

    private static void AddAtomicExecutor(IServiceCollection services) {
        services.AddScoped(provider => {
            IAtomicCommandExecutor executor = Substitute.For<IAtomicCommandExecutor>();
            executor.ExecuteAsync(Arg.Any<Func<CancellationToken, Task<int>>>(), Arg.Any<CancellationToken>())
                .Returns(async call => {
                    CancellationToken token = call.Arg<CancellationToken>();
                    int count = await call.Arg<Func<CancellationToken, Task<int>>>()(token);
                    IUnitOfWork unit = provider.GetRequiredService<IUnitOfWork>();
                    if (unit.HasPendingChanges) {
                        await unit.SaveChangesAsync(token);
                    }
                    return count;
                });
            return executor;
        });
    }

    [ExcludeFromCodeCoverage]
    private sealed class MutableClock(DateTime now) : TimeProvider {
        public DateTime Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => new(Now);
    }
}
