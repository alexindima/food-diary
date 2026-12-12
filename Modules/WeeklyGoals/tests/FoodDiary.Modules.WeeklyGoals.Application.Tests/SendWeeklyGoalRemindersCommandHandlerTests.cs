using FoodDiary.Modules.WeeklyGoals.Application.Commands.SendWeeklyGoalReminders;
using FoodDiary.Modules.WeeklyGoals.Contracts.Commands.SendWeeklyGoalReminders;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.WeeklyGoals.Application.Abstractions.Common;
using FoodDiary.Modules.WeeklyGoals.Domain.Entities;
using FoodDiary.Modules.WeeklyGoals.Domain.Enums;
using FoodDiary.Modules.WeeklyGoals.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyGoals.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class SendWeeklyGoalRemindersCommandHandlerTests {
    private static readonly DateTime WeekStart = new(2026, 8, 10, 0, 0, 0, DateTimeKind.Utc);
    private static readonly DateTime ReminderUtcTime = new(2026, 8, 10, 17, 5, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData(345, -330, 15, 0)]
    [InlineData(-210, 225, 15, 0)]
    [InlineData(-210, 10289, 1439, 6)]
    [InlineData(840, -840, 0, 0)]
    [InlineData(-840, 10919, 1439, 6)]
    public async Task TypedReminder_UsesLocalWeekAtUtcBoundariesAndDeduplicatesDate(
        int offsetMinutes, int utcMinutesFromWeekStart, int localTimeMinutes, int localDayOffset) {
        var goal = WeeklyGoal.CreateWithReminder(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, 5,
            WeeklyGoalReminderSettings.EnabledAt(
                TimeOnly.FromTimeSpan(TimeSpan.FromMinutes(localTimeMinutes)), TimeSpan.FromMinutes(offsetMinutes)));
        IWeeklyGoalRepository repository = Substitute.For<IWeeklyGoalRepository>();
        repository.GetReminderCandidatesAsync(
                Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<int>(), Arg.Any<int>(), Arg.Any<CancellationToken>())
            .Returns([goal]);
        INotificationWriter writer = Substitute.For<INotificationWriter>();
        var batch = new RecordingBatch();
        var processor = new SendWeeklyGoalRemindersCommandHandler(
            repository, writer, batch, new FixedTimeProvider(WeekStart.AddMinutes(utcMinutesFromWeekStart)));

        int first = await processor.Handle(new SendWeeklyGoalRemindersCommand(), CancellationToken.None);
        int repeated = await processor.Handle(new SendWeeklyGoalRemindersCommand(), CancellationToken.None);

        Assert.Multiple(() => {
            Assert.Equal(1, first);
            Assert.Equal(0, repeated);
            Assert.Equal(new DateOnly(2026, 8, 10).AddDays(localDayOffset), goal.LastReminderLocalDate);
        });
        await writer.Received(1).AddAsync(
            Arg.Is<NotificationRequest>(notification => notification.UserId == goal.UserId), sendWebPush: true, Arg.Any<CancellationToken>());
        Assert.Equal(1, batch.Commits);
    }

    [Fact]
    public async Task ProcessAsync_WhenReminderIsDue_SendsOnlyOnceForLocalDate() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 21 * 60, timeZoneOffsetMinutes: 240);
        IWeeklyGoalRepository repository = Substitute.For<IWeeklyGoalRepository>();
        repository.GetReminderCandidatesAsync(
                Arg.Any<DateTime>(),
                Arg.Any<DateTime>(),
                Arg.Any<int>(),
                Arg.Any<int>(),
                Arg.Any<CancellationToken>())
            .Returns([goal]);
        INotificationWriter notificationWriter = Substitute.For<INotificationWriter>();
        var batch = new RecordingBatch();
        var processor = new SendWeeklyGoalRemindersCommandHandler(
            repository,
            notificationWriter,
            batch,
            new FixedTimeProvider(ReminderUtcTime));

        int firstResult = await processor.Handle(new SendWeeklyGoalRemindersCommand(), CancellationToken.None);
        int secondResult = await processor.Handle(new SendWeeklyGoalRemindersCommand(), CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(1, firstResult),
            () => Assert.Equal(0, secondResult),
            () => Assert.Equal(new DateOnly(2026, 8, 10), goal.LastReminderLocalDate));
        await notificationWriter.Received(1).AddAsync(
            Arg.Is<NotificationRequest>(notification => notification.UserId == goal.UserId),
            sendWebPush: true,
            cancellationToken: Arg.Any<CancellationToken>());
        Assert.Equal(1, batch.Commits);
    }

    [Fact]
    public async Task ProcessAsync_WhenReminderConfigurationIsMissing_DoesNothing() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null);
        IWeeklyGoalRepository repository = Substitute.For<IWeeklyGoalRepository>();
        repository.GetReminderCandidatesAsync(
                Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<int>(), Arg.Any<int>(),
                Arg.Any<CancellationToken>())
            .Returns([goal]);
        INotificationWriter writer = Substitute.For<INotificationWriter>();
        var batch = new RecordingBatch();
        var processor = new SendWeeklyGoalRemindersCommandHandler(
            repository, writer, batch, new FixedTimeProvider(ReminderUtcTime));

        int sent = await processor.Handle(new SendWeeklyGoalRemindersCommand(), CancellationToken.None);

        Assert.Equal(0, sent);
        await writer.DidNotReceiveWithAnyArgs().AddAsync(default!, default, default);
        Assert.Equal(0, batch.Commits);
    }

    [Fact]
    public async Task ProcessAsync_WhenExecutionIsDelayed_SendsCatchUpReminderForSameLocalDay() {
        var goal = WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 9 * 60, timeZoneOffsetMinutes: 0);
        IWeeklyGoalRepository repository = Substitute.For<IWeeklyGoalRepository>();
        repository.GetReminderCandidatesAsync(
                Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<int>(), Arg.Any<int>(), Arg.Any<CancellationToken>())
            .Returns([goal]);
        INotificationWriter writer = Substitute.For<INotificationWriter>();
        var batch = new RecordingBatch();
        var processor = new SendWeeklyGoalRemindersCommandHandler(
            repository, writer, batch, new FixedTimeProvider(WeekStart.AddHours(18)));

        int sent = await processor.Handle(new SendWeeklyGoalRemindersCommand(), CancellationToken.None);

        Assert.Equal(1, sent);
        await writer.Received(1).AddAsync(
            Arg.Any<NotificationRequest>(),
            sendWebPush: true,
            cancellationToken: Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ProcessAsync_WithMoreThanOneBatch_ProcessesEveryCandidate() {
        WeeklyGoal[] goals = [.. Enumerable.Range(0, 501).Select(_ => WeeklyGoal.Create(
            UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, targetDays: 5,
            reminderEnabled: true, reminderTimeMinutes: 9 * 60, timeZoneOffsetMinutes: 0))];
        IWeeklyGoalRepository repository = Substitute.For<IWeeklyGoalRepository>();
        repository.GetReminderCandidatesAsync(
                Arg.Any<DateTime>(), Arg.Any<DateTime>(), Arg.Any<int>(), Arg.Any<int>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                int offset = call.ArgAt<int>(2);
                int limit = call.ArgAt<int>(3);
                return Task.FromResult<IReadOnlyList<WeeklyGoal>>([.. goals.Skip(offset).Take(limit)]);
            });
        INotificationWriter writer = Substitute.For<INotificationWriter>();
        var batch = new RecordingBatch();
        var processor = new SendWeeklyGoalRemindersCommandHandler(
            repository, writer, batch, new FixedTimeProvider(WeekStart.AddHours(18)));

        int sent = await processor.Handle(new SendWeeklyGoalRemindersCommand(), CancellationToken.None);

        Assert.Equal(501, sent);
        await repository.Received(1).GetReminderCandidatesAsync(
            Arg.Any<DateTime>(), Arg.Any<DateTime>(), 500, 500, Arg.Any<CancellationToken>());
        Assert.Equal(2, batch.Commits);
    }

    [Theory]
    [InlineData(240, 1426, 0)]
    [InlineData(-210, 1439, 15)]
    [InlineData(-840, 1439, 15)]
    [InlineData(840, 1425, 0)]
    public async Task ReminderBetweenFinalTicks_IsDeliveredOnceForSundayAcrossTheWeekBoundary(
        int offset, int minutes, int minutesAfterMidnight) {
        var goal = WeeklyGoal.Create(UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, 5,
            reminderEnabled: false, reminderTimeMinutes: null, timeZoneOffsetMinutes: null);
        goal.Update(5, reminderEnabled: true, minutes, offset, WeekStart);
        DateTime now = WeekStart.AddDays(7).AddMinutes(minutesAfterMidnight - offset);
        IWeeklyGoalRepository repository = Substitute.For<IWeeklyGoalRepository>();
        repository.GetReminderCandidatesAsync(Arg.Is<DateTime>(start => start <= WeekStart),
            Arg.Is<DateTime>(end => end >= WeekStart), 0, 500, Arg.Any<CancellationToken>()).Returns([goal]);
        INotificationWriter writer = Substitute.For<INotificationWriter>();
        var batch = new RecordingBatch();
        var handler = new SendWeeklyGoalRemindersCommandHandler(repository, writer, batch, new FixedTimeProvider(now));

        Assert.Equal(1, await handler.Handle(new SendWeeklyGoalRemindersCommand(), CancellationToken.None));
        Assert.Equal(0, await handler.Handle(new SendWeeklyGoalRemindersCommand(), CancellationToken.None));
        Assert.Equal(DateOnly.FromDateTime(WeekStart.AddDays(6)), goal.LastReminderLocalDate);
        Assert.Equal(now, goal.ModifiedOnUtc);
        Assert.Equal(1, batch.Commits);
    }

    [Fact]
    public async Task ReminderRescheduledAfterInitialSelection_IsNotSentFromStaleSnapshot() {
        var goal = WeeklyGoal.Create(UserId.New(), WeekStart, WeeklyGoalType.DiaryLogging, 5,
            reminderEnabled: true, reminderTimeMinutes: 60, timeZoneOffsetMinutes: 0);
        IWeeklyGoalRepository repository = Substitute.For<IWeeklyGoalRepository>();
        repository.GetReminderCandidatesAsync(Arg.Any<DateTime>(), Arg.Any<DateTime>(), 0, 500, Arg.Any<CancellationToken>()).Returns([goal]);
        INotificationWriter writer = Substitute.For<INotificationWriter>();
        var batch = new RecordingBatch(() => goal.Update(5, reminderEnabled: true, reminderTimeMinutes: 1320,
            timeZoneOffsetMinutes: 0, ReminderUtcTime));
        var handler = new SendWeeklyGoalRemindersCommandHandler(repository, writer, batch, new FixedTimeProvider(ReminderUtcTime));

        Assert.Equal(0, await handler.Handle(new SendWeeklyGoalRemindersCommand(), CancellationToken.None));
        Assert.Equal(1, batch.Commits);
        Assert.Null(goal.LastReminderLocalDate);
        await writer.DidNotReceiveWithAnyArgs().AddAsync(default!, default, default);
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingBatch(Action? beforeReload = null) : IWeeklyGoalReminderBatch {
        public int Commits { get; private set; }

        public async Task<int> ExecuteAsync(IReadOnlyList<WeeklyGoal> candidates,
            Func<IReadOnlyList<WeeklyGoal>, CancellationToken, Task<int>> send, CancellationToken cancellationToken) {
            beforeReload?.Invoke();
            int count = await send(candidates, cancellationToken);
            Commits++;
            return count;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow);
    }
}
