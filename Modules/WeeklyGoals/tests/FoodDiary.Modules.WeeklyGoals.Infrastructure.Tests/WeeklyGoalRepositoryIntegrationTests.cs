using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure;
using FoodDiary.Outbox.Infrastructure;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Audit.Infrastructure;
using FoodDiary.Email.Infrastructure;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Common;
using FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Models;
using FoodDiary.Domain.Primitives;

using FoodDiary.Modules.WeeklyGoals.Infrastructure.Persistence;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.WeeklyGoals.Domain.Entities;
using FoodDiary.Modules.WeeklyGoals.Domain.Enums;
using FoodDiary.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.WeeklyGoals.Infrastructure.Tests;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class WeeklyGoalRepositoryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task Repository_AddsReadsTracksAndFindsReminderCandidates() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"weekly-goal-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        await using ServiceProvider provider = CreateProvider(context);
        IWeeklyGoalRepository repository = provider.GetRequiredService<IWeeklyGoalRepository>();
        WeeklyGoalsDbContext owned = provider.GetRequiredService<WeeklyGoalsDbContext>();
        var weekStartUtc = new DateTime(2026, 8, 10, 0, 0, 0, DateTimeKind.Utc);
        var goal = WeeklyGoal.Create(
            user.Id,
            weekStartUtc,
            WeeklyGoalType.DiaryLogging,
            targetDays: 5,
            reminderEnabled: true,
            reminderTimeMinutes: 570,
            timeZoneOffsetMinutes: 240);

        await repository.AddAsync(goal, CancellationToken.None);
        await provider.GetRequiredService<IUnitOfWork>().SaveChangesAsync();
        owned.ChangeTracker.Clear();

        WeeklyGoalReadModel? projection = await repository.GetReadModelAsync(user.Id, weekStartUtc);
        Assert.Equal(new WeeklyGoalReadModel(goal.Id, weekStartUtc, goal.Type, 5, ReminderEnabled: true, 570, 240), projection);
        Assert.Empty(owned.ChangeTracker.Entries());
        Assert.Null(await repository.GetReadModelAsync(UserId.New(), weekStartUtc));
        Assert.Null(await repository.GetReadModelAsync(user.Id, weekStartUtc.AddDays(7)));

        WeeklyGoal? untracked = await repository.GetAsync(user.Id, weekStartUtc, cancellationToken: CancellationToken.None);
        Assert.NotNull(untracked);
        Assert.Equal(EntityState.Detached, owned.Entry(untracked).State);

        WeeklyGoal? tracked = await repository.GetAsync(
            user.Id,
            weekStartUtc,
            asTracking: true,
            cancellationToken: CancellationToken.None);
        IReadOnlyList<WeeklyGoal> reminders = await repository.GetReminderCandidatesAsync(
            weekStartUtc.AddDays(-7),
            weekStartUtc.AddDays(7),
            after: null,
            limit: 10,
            CancellationToken.None);

        Assert.NotNull(tracked);
        Assert.Multiple(
            () => Assert.Equal(EntityState.Unchanged, owned.Entry(tracked).State),
            () => Assert.Equal(goal.Id, tracked.Id),
            () => Assert.Equal(goal.Id, Assert.Single(reminders).Id));
    }

    [RequiresDockerFact]
    public async Task ReminderCandidates_DisablingLastRowOfPageDoesNotSkipNextGoal() {
        await using FoodDiaryDbContext editor = await databaseFixture.CreateDbContextAsync();
        await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(editor.Database.GetConnectionString()!);
        var week = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc);
        DateTime nextWeek = week.AddDays(7);
        for (int index = 0; index < 4; index++) {
            var user = User.Create($"weekly-page-{Guid.NewGuid():N}@example.com", "hash");
            editor.AddRange(user, WeeklyGoal.Create(user.Id, index == 3 ? nextWeek : week, WeeklyGoalType.DiaryLogging, 5,
                reminderEnabled: true, reminderTimeMinutes: 540, timeZoneOffsetMinutes: 0));
        }
        await editor.SaveChangesAsync();
        editor.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(worker);
        IWeeklyGoalRepository repository = provider.GetRequiredService<IWeeklyGoalRepository>();
        IReadOnlyList<WeeklyGoal> first = await repository.GetReminderCandidatesAsync(week, nextWeek, after: null, limit: 2);
        Assert.Equal(2, first.Count);

        WeeklyGoal selected = first[^1];
        WeeklyGoal changed = await editor.WeeklyGoals.SingleAsync(goal => goal.Id == selected.Id);
        changed.Update(5, reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null, week.AddDays(1));
        await editor.SaveChangesAsync();

        var cursor = new WeeklyGoalReminderCursor(selected.WeekStartUtc, selected.Id);
        IReadOnlyList<WeeklyGoal> next = await repository.GetReminderCandidatesAsync(week, nextWeek, cursor, limit: 2);
        Assert.Equal([week, nextWeek], next.Select(goal => goal.WeekStartUtc));
        Assert.DoesNotContain(next, goal => first.Any(seen => seen.Id == goal.Id));
    }

    [RequiresDockerTheory]
    [InlineData(true, true)]
    [InlineData(false, true)]
    [InlineData(false, false)]
    public async Task ReminderBatchAndEditsShareOneLockAndReadCommittedSettings(bool editFirst, bool disable) {
        await using FoodDiaryDbContext setup = await databaseFixture.CreateDbContextAsync();
        string connection = setup.Database.GetConnectionString()!;
        var user = User.Create("weekly-goal-race@example.com", "hash");
        var other = User.Create("weekly-goal-control@example.com", "hash");
        var week = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc);
        DateTime now = week.AddHours(12);
        setup.AddRange(user, other,
            WeeklyGoal.Create(user.Id, week, WeeklyGoalType.DiaryLogging, 5, reminderEnabled: true, 540, 0),
            WeeklyGoal.Create(other.Id, week, WeeklyGoalType.DiaryLogging, 5, reminderEnabled: true, 540, 0));
        await setup.SaveChangesAsync();
        setup.ChangeTracker.Clear();

        await using FoodDiaryDbContext worker = databaseFixture.CreateDbContext(connection);
        await using FoodDiaryDbContext editor = databaseFixture.CreateDbContext(connection);
        await using ServiceProvider jobServices = CreateProvider(worker);
        await using ServiceProvider editServices = CreateProvider(editor);
        IWeeklyGoalReminderBatch batch = jobServices.GetRequiredService<IWeeklyGoalReminderBatch>();
        IWeeklyGoalTransactionRunner edits = editServices.GetRequiredService<IWeeklyGoalTransactionRunner>();
        IWeeklyGoalRepository read = jobServices.GetRequiredService<IWeeklyGoalRepository>();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        CancellationToken token = timeout.Token;
        IReadOnlyList<WeeklyGoal> snapshots = await read.GetReminderCandidatesAsync(week, week, after: null, 500, token);
        Assert.Equal(2, snapshots.Count);
        Assert.Empty(jobServices.GetRequiredService<WeeklyGoalsDbContext>().ChangeTracker.Entries());
        var entered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

        Task<int> first = editFirst ? EditAsync() : DispatchAsync();
        await Task.WhenAny(first, entered.Task);
        if (first.IsCompleted) {
            await first;
        }
        Task<int> second = editFirst ? DispatchAsync() : EditAsync();
        bool waiting = false;
        try {
            while (!second.IsCompleted) {
                waiting = await setup.Database.SqlQueryRaw<bool>("""
                    SELECT EXISTS (
                        SELECT FROM pg_locks WHERE database = (SELECT oid FROM pg_database WHERE datname = current_database())
                            AND locktype = 'advisory' AND NOT granted) AS "Value"
                    """).SingleAsync(token);
                if (waiting) {
                    break;
                }
                await Task.Delay(20, token);
            }
        } finally {
            release.SetResult();
        }
        int[] counts = await Task.WhenAll(first, second);
        Assert.True(waiting, "An edit and delivery of the same user/week must wait for each other.");
        Assert.Equal(editFirst ? 1 : 2, counts[editFirst ? 1 : 0]);
        WeeklyGoal updated = await setup.WeeklyGoals.AsNoTracking().SingleAsync(goal => goal.UserId == user.Id, token);
        WeeklyGoal control = await setup.WeeklyGoals.AsNoTracking().SingleAsync(goal => goal.UserId == other.Id, token);
        Assert.Equal(!disable, updated.ReminderEnabled);
        Assert.Equal(disable ? (DateOnly?)null : DateOnly.FromDateTime(now), updated.LastReminderLocalDate);
        Assert.Equal(DateOnly.FromDateTime(now), control.LastReminderLocalDate);

        Task<int> EditAsync() => edits.ExecuteSerializedAsync(user.Id, week, async ct => {
            WeeklyGoal? goal = await editServices.GetRequiredService<IWeeklyGoalRepository>().GetAsync(user.Id, week, asTracking: true, ct);
            Assert.NotNull(goal);
            if (editFirst) {
                entered.SetResult();
                await release.Task.WaitAsync(ct);
            }
            goal.Update(7, !disable, disable ? null : 540, disable ? null : 0, now);
            return 0;
        }, token);

        Task<int> DispatchAsync() => batch.ExecuteAsync(snapshots, async (goals, ct) => {
            if (!editFirst) {
                entered.SetResult();
                await release.Task.WaitAsync(ct);
            }
            foreach (WeeklyGoal goal in goals) {
                goal.MarkReminderSent(DateOnly.FromDateTime(now), now);
            }
            return goals.Count;
        }, token);
    }

    [RequiresDockerFact]
    public async Task TransactionRunner_SerializesConcurrentCreationForSameUserAndWeek() {
        await using FoodDiaryDbContext setupContext = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"weekly-goal-race-{Guid.NewGuid():N}@example.com", "hash");
        setupContext.Users.Add(user);
        await setupContext.SaveChangesAsync();
        var weekStartUtc = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc);
        string connectionString = setupContext.Database.GetConnectionString()!;

        await using FoodDiaryDbContext firstContext = databaseFixture.CreateDbContext(connectionString);
        await using FoodDiaryDbContext secondContext = databaseFixture.CreateDbContext(connectionString);

        Task first = CreateGoalWithRunnerAsync(firstContext, user.Id, weekStartUtc);
        Task second = CreateGoalWithRunnerAsync(secondContext, user.Id, weekStartUtc);
        await Task.WhenAll(first, second);

        await using FoodDiaryDbContext verificationContext = databaseFixture.CreateDbContext(connectionString);
        Assert.Equal(1, await verificationContext.WeeklyGoals.CountAsync(
            goal => goal.UserId == user.Id && goal.WeekStartUtc == weekStartUtc));
    }

    [RequiresDockerFact]
    public async Task FailedSerializedAttemptClearsOwnerChangesAndCanBeRetriedAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"weekly-retry-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        await using ServiceProvider provider = CreateProvider(context);
        IWeeklyGoalRepository repository = provider.GetRequiredService<IWeeklyGoalRepository>();
        WeeklyGoalsDbContext owned = provider.GetRequiredService<WeeklyGoalsDbContext>();
        IWeeklyGoalTransactionRunner runner = provider.GetRequiredService<IWeeklyGoalTransactionRunner>();
        var week = new DateTime(2026, 8, 17, 0, 0, 0, DateTimeKind.Utc);
        Assert.Equal(typeof(WeeklyGoal), Assert.Single(owned.Model.GetEntityTypes()).ClrType);
        Assert.Same(context.Database.GetDbConnection(), owned.Database.GetDbConnection());
        await Assert.ThrowsAsync<InvalidOperationException>(() => runner.ExecuteSerializedAsync<bool>(user.Id, week, async token => {
            await repository.AddAsync(WeeklyGoal.Create(user.Id, week, WeeklyGoalType.DiaryLogging, targetDays: 5, reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null), token);
            await provider.GetRequiredService<IUnitOfWork>().SaveChangesAsync(token);
            throw new InvalidOperationException("Injected failure after owner save.");
        }));
        Assert.Empty(owned.ChangeTracker.Entries());
        Assert.Null(await repository.GetAsync(user.Id, week));
        await runner.ExecuteSerializedAsync(user.Id, week, async token => {
            await repository.AddAsync(WeeklyGoal.Create(user.Id, week, WeeklyGoalType.DiaryLogging, targetDays: 5, reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null), token);
            return true;
        });
        Assert.NotNull(await repository.GetAsync(user.Id, week));
        Assert.Empty(context.ChangeTracker.Entries<WeeklyGoal>());
    }

    private static async Task CreateGoalWithRunnerAsync(
        FoodDiaryDbContext context,
        UserId userId,
        DateTime weekStartUtc) {
        await using ServiceProvider provider = CreateProvider(context);
        IWeeklyGoalRepository repository = provider.GetRequiredService<IWeeklyGoalRepository>();
        IWeeklyGoalTransactionRunner runner = provider.GetRequiredService<IWeeklyGoalTransactionRunner>();
        await runner.ExecuteSerializedAsync(
            userId,
            weekStartUtc,
            async cancellationToken => {
                WeeklyGoal? goal = await repository.GetAsync(
                    userId, weekStartUtc, asTracking: true, cancellationToken);
                if (goal is null) {
                    await repository.AddAsync(
                        WeeklyGoal.Create(
                            userId,
                            weekStartUtc,
                            WeeklyGoalType.DiaryLogging,
                            targetDays: 5,
                            reminderEnabled: false,
                            reminderTimeMinutes: null,
                            timeZoneOffsetMinutes: null),
                        cancellationToken);
                }

                return true;
            },
            CancellationToken.None);
    }

    private static ServiceProvider CreateProvider(FoodDiaryDbContext context) {
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().Build()).AddOutboxProcessing(new ConfigurationBuilder().Build()).AddAuditInfrastructure().AddEmailInfrastructure().AddOutboxReplayManagement();
        services.AddSingleton(context);
        services.AddSingleton<SharedPersistenceDbContext>(context);
        services.AddSingleton<IDomainEventPublisher, NoEvents>();
        services.AddWeeklyGoalsModule();
        return services.BuildServiceProvider();
    }

    [ExcludeFromCodeCoverage]
    private sealed class NoEvents : IDomainEventPublisher {
        public Task PublishAsync(IDomainEvent domainEvent, CancellationToken cancellationToken = default) => Task.CompletedTask;
    }
}
