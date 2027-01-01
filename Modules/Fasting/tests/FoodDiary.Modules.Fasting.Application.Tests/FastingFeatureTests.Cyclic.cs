using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Fasting.Application.Services;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Fasting.Application.Commands.PostponeCyclicDay;
using FoodDiary.Modules.Fasting.Application.Commands.SkipCyclicDay;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Tests;

public partial class FastingFeatureTests {
    [Theory]
    [InlineData(false, FastingOccurrenceKind.EatDay)]
    [InlineData(true, FastingOccurrenceKind.FastDay)]
    public async Task CyclicDayChange_AtTargetInTwoDayFast_CountsCompletedDayAndKeepsPlanAsync(
        bool postpone, FastingOccurrenceKind nextKind) {
        var owner = UserId.New();
        var plan = FastingPlan.CreateCyclic(owner, 2, 1, 16, 8, FixedNow, FixedNow);
        var first = FastingOccurrence.Create(plan.Id, owner, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        first.UpdateCheckIn(2, 4, 4, [], checkInNotes: null, FixedNow.AddHours(12));
        var plans = new InMemoryFastingPlanRepository(plan);
        var rows = new InMemoryFastingOccurrenceRepository(first);
        ICurrentUserAccessService access = CreateCurrentUserAccessService(owner);
        DateTime now = FixedNow.AddHours(24);
        var clock = new FixedDateTimeProvider(now);
        Result<FastingSessionModel> result = postpone
            ? await new PostponeCyclicDayCommandHandler(plans, rows, access, clock, Calendar())
                .Handle(new PostponeCyclicDayCommand(owner.Value, first.Id.Value), CancellationToken.None)
            : await new SkipCyclicDayCommandHandler(plans, rows, access, clock, Calendar())
                .Handle(new SkipCyclicDayCommand(owner.Value, first.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(FastingPlanStatus.Active, plan.Status);
        Assert.Equal(FastingOccurrenceStatus.Completed, first.Status);
        Assert.Equal(now, first.EndedAtUtc);
        Assert.Null(first.ScheduledForUtc);
        Assert.Equal(nextKind.ToString(), result.Value.OccurrenceKind);
        Assert.Equal(postpone ? 2 : 1, result.Value.CyclicPhaseDayNumber);
        Assert.Equal("Active", result.Value.Status);
        Assert.Equal(now, result.Value.StartedAtUtc);

        (FastingStatsModel stats, IReadOnlyList<FastingDayModel> week) = await Analytics(rows, new InMemoryFastingCheckInRepository())
            .GetStatsAsync(owner, now, CancellationToken.None);
        Assert.Equal(1, stats.CurrentStreak);
        Assert.Equal(1, stats.TotalCompleted);
        Assert.Equal(100, stats.CompletionRateLast30Days);
        Assert.Equal(new FastingDayModel(DateOnly.FromDateTime(FixedNow), 24, 1, 1, 1), week[0]);
    }

    [Fact]
    public async Task CyclicDayChange_OnePlusTwo_RecordsBothEatingWindowsButCountsOnlyTheFastAsync() {
        var owner = UserId.New();
        var plan = FastingPlan.CreateCyclic(owner, 1, 2, 16, 8, FixedNow, FixedNow);
        var first = FastingOccurrence.Create(plan.Id, owner, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var plans = new InMemoryFastingPlanRepository(plan);
        var rows = new InMemoryFastingOccurrenceRepository(first);
        ICurrentUserAccessService access = CreateCurrentUserAccessService(owner);
        DateTime firstEnd = FixedNow.AddHours(24);
        DateTime secondEnd = firstEnd.AddHours(8);
        DateTime thirdEnd = secondEnd.AddHours(24);

        Result<FastingSessionModel> eating = await new SkipCyclicDayCommandHandler(
            plans, rows, access, new FixedDateTimeProvider(firstEnd), Calendar())
            .Handle(new SkipCyclicDayCommand(owner.Value, first.Id.Value), CancellationToken.None);
        ResultAssert.Success(eating);
        Assert.Equal(("EatDay", 1, 8), (eating.Value.OccurrenceKind, eating.Value.CyclicPhaseDayNumber, eating.Value.PlannedDurationHours));
        rows.StoredOccurrences[^1].UpdateCheckIn(3, 3, 3, [], checkInNotes: null, firstEnd.AddHours(1));
        Result<FastingSessionModel> next = await new PostponeCyclicDayCommandHandler(
            plans, rows, access, new FixedDateTimeProvider(secondEnd), Calendar())
            .Handle(new PostponeCyclicDayCommand(owner.Value, eating.Value.Id), CancellationToken.None);
        ResultAssert.Success(next);
        Assert.Equal(("EatDay", 2, 8), (next.Value.OccurrenceKind, next.Value.CyclicPhaseDayNumber, next.Value.PlannedDurationHours));
        Result<FastingSessionModel> fasting = await new SkipCyclicDayCommandHandler(
            plans, rows, access, new FixedDateTimeProvider(thirdEnd), Calendar())
            .Handle(new SkipCyclicDayCommand(owner.Value, next.Value.Id), CancellationToken.None);
        ResultAssert.Success(fasting);
        Assert.Equal(("FastDay", 1, 24), (fasting.Value.OccurrenceKind, fasting.Value.CyclicPhaseDayNumber, fasting.Value.PlannedDurationHours));

        FastingAnalyticsService analytics = Analytics(rows, new InMemoryFastingCheckInRepository());
        PagedResponse<FastingSessionModel> history = await analytics.GetHistoryAsync(
            owner, 1, 10, fromUtc: null, toUtc: null, sessionId: null, CancellationToken.None);
        Assert.Equal(["Active", "Completed", "Completed", "Completed"], history.Data.Select(row => row.Status), StringComparer.Ordinal);
        Assert.Equal(["FastDay", "EatDay", "EatDay", "FastDay"], history.Data.Select(row => row.OccurrenceKind), StringComparer.Ordinal);
        (FastingStatsModel stats, IReadOnlyList<FastingDayModel> week) = await analytics.GetStatsAsync(owner, thirdEnd, CancellationToken.None);
        Assert.Equal(1, stats.TotalCompleted);
        Assert.Null(stats.LastCheckInAtUtc);
        Assert.Equal(24, stats.AverageDurationHours);
        Assert.Equal(1, week.Sum(day => day.SessionCount));
        Assert.Equal(1, week.Sum(day => day.CompletedCount));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CyclicDayChange_RetryDoesNotChangeTheNewOccurrenceAsync(bool postpone) {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 1, 3, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var plans = new InMemoryFastingPlanRepository(plan);
        var occurrences = new InMemoryFastingOccurrenceRepository(occurrence);
        ICurrentUserAccessService access = CreateCurrentUserAccessService(userId);
        var clock = new FixedDateTimeProvider();
        var skipHandler = new SkipCyclicDayCommandHandler(plans, occurrences, access, clock, Calendar());
        var postponeHandler = new PostponeCyclicDayCommandHandler(plans, occurrences, access, clock, Calendar());
        Task<Result<FastingSessionModel>> ApplyAsync(CancellationToken token) => postpone
            ? postponeHandler.Handle(new PostponeCyclicDayCommand(userId.Value, occurrence.Id.Value), token)
            : skipHandler.Handle(new SkipCyclicDayCommand(userId.Value, occurrence.Id.Value), token);

        Result<FastingSessionModel> first = await ApplyAsync(CancellationToken.None);
        ResultAssert.Success(first);
        Result<FastingSessionModel> repeated = await ApplyAsync(CancellationToken.None);
        Assert.Equal("Fasting.SessionChanged", repeated.Error.Code);
        Assert.Equal(2, occurrences.StoredOccurrences.Count);
        FastingOccurrence active = Assert.Single(occurrences.StoredOccurrences, item => item.Status == FastingOccurrenceStatus.Active);
        Assert.Equal(first.Value.Id, active.Id.Value);
    }

    [Fact]
    public async Task SkipCyclicDay_WhenActiveFastDay_CreatesEatDayOccurrence() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 1, 3, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository(current: occurrence);
        var handler = new SkipCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            occurrenceRepo,
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new SkipCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("EatDay", result.Value.OccurrenceKind);
        Assert.Equal(1, result.Value.CyclicPhaseDayNumber);
        Assert.Equal(3, result.Value.CyclicPhaseDayTotal);
        Assert.Equal("Active", result.Value.Status);
        Assert.Equal("Skipped", occurrence.Status.ToString());
        Assert.Contains(occurrenceRepo.StoredOccurrences, x => x.Kind == FastingOccurrenceKind.EatDay);
    }

    [Fact]
    public async Task SkipCyclicDay_WhenActiveEatDay_StartsFastPhaseFromFirstDay() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 10, 10, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.EatDay, FixedNow, 15, 8);
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository(current: occurrence);
        var handler = new SkipCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            occurrenceRepo,
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new SkipCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("FastDay", result.Value.OccurrenceKind);
        Assert.Equal(1, result.Value.CyclicPhaseDayNumber);
        Assert.Equal(10, result.Value.CyclicPhaseDayTotal);
        Assert.Equal("Active", result.Value.Status);
        Assert.Equal("Skipped", occurrence.Status.ToString());
        Assert.Contains(occurrenceRepo.StoredOccurrences, x => x.Kind == FastingOccurrenceKind.FastDay && x.SequenceNumber == 21);
    }

    [Fact]
    public async Task SkipCyclicDay_WithDeletedUser_ReturnsAccountDeleted() {
        User user = CreateUser(UserId.New());
        user.DeleteAccount(FixedNow);
        var plan = FastingPlan.CreateCyclic(user.Id, 1, 3, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository(current: occurrence);
        var handler = new SkipCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            occurrenceRepo,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new SkipCyclicDayCommand(user.Id.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.Equal(FastingOccurrenceStatus.Active, occurrence.Status);
        Assert.Single(occurrenceRepo.StoredOccurrences);
    }

    [Fact]
    public async Task SkipCyclicDay_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new SkipCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(),
            new InMemoryFastingOccurrenceRepository(),
            CreateCurrentUserAccessService(UserId.New()),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new SkipCyclicDayCommand(Guid.Empty, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task SkipCyclicDay_WhenNoCurrentOccurrence_ReturnsNoActiveSession() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 1, 3, 16, 8, FixedNow, FixedNow);
        var handler = new SkipCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new SkipCyclicDayCommand(userId.Value, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.NoActiveSession", result.Error.Code);
    }

    [Fact]
    public async Task SkipCyclicDay_WhenCurrentPlanCannotBeLoaded_ReturnsNoActiveSession() {
        var userId = UserId.New();
        var occurrence = FastingOccurrence.Create(FastingPlanId.New(), userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var handler = new SkipCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new SkipCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.NoActiveSession", result.Error.Code);
    }

    [Fact]
    public async Task SkipCyclicDay_WithIntermittentPlan_ReturnsInvalidCyclicAction() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateIntermittent(userId, FastingProtocol.Fast16Eat8, 16, 8, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastingWindow, FixedNow, 1, 16);
        var handler = new SkipCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new SkipCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.InvalidCyclicAction", result.Error.Code);
    }

    [Fact]
    public async Task SkipCyclicDay_WhenOccurrenceCannotBeSkipped_ReturnsInvalidCyclicAction() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 1, 3, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        occurrence.Complete(FixedNow.AddHours(1));
        var handler = new SkipCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new PassthroughCurrentFastingOccurrenceRepository(occurrence),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new SkipCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.InvalidCyclicAction", result.Error.Code);
        Assert.Contains("cannot be skipped", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PostponeCyclicDay_SchedulesLocalMidnightAndPersistsTheCalendarDateAsync() {
        var owner = UserId.New();
        var plan = FastingPlan.CreateCyclic(owner, 1, 3, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, owner, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var handler = new PostponeCyclicDayCommandHandler(new InMemoryFastingPlanRepository(plan),
            new InMemoryFastingOccurrenceRepository(occurrence), CreateCurrentUserAccessService(owner),
            new FixedDateTimeProvider(), Calendar(TimeZoneInfo.FindSystemTimeZoneById("Pacific/Auckland")));

        Result<FastingSessionModel> result = await handler.Handle(
            new PostponeCyclicDayCommand(owner.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(new DateTime(2026, 4, 7, 12, 0, 0, DateTimeKind.Utc), occurrence.ScheduledForUtc);
        Assert.Equal(new DateTime(2026, 4, 8, 0, 0, 0, DateTimeKind.Utc), plan.CyclicNextPhaseDateUtc);
    }

    [Fact]
    public async Task PostponeCyclicDay_WhenActiveFastDay_CreatesEatDayOccurrence() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 1, 3, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository(current: occurrence);
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            occurrenceRepo,
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new PostponeCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("EatDay", result.Value.OccurrenceKind);
        Assert.Equal("Active", result.Value.Status);
        Assert.Equal("Postponed", occurrence.Status.ToString());
        Assert.Contains(occurrenceRepo.StoredOccurrences, x => x.Kind == FastingOccurrenceKind.EatDay);
    }

    [Fact]
    public async Task PostponeCyclicDay_WhenActiveFastDayInMultiDayPhase_CreatesNextFastDayOccurrence() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 10, 3, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository(current: occurrence);
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            occurrenceRepo,
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new PostponeCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("FastDay", result.Value.OccurrenceKind);
        Assert.Equal(2, result.Value.CyclicPhaseDayNumber);
        Assert.Equal(10, result.Value.CyclicPhaseDayTotal);
        Assert.Equal("Active", result.Value.Status);
        Assert.Equal("Postponed", occurrence.Status.ToString());
        Assert.Contains(occurrenceRepo.StoredOccurrences, x => x.Kind == FastingOccurrenceKind.FastDay && x.SequenceNumber == 2);
    }

    [Fact]
    public async Task PostponeCyclicDay_WhenActiveLastEatDay_StartsFastPhaseFromFirstDay() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 10, 10, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.EatDay, FixedNow, 20, 8);
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository(current: occurrence);
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            occurrenceRepo,
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new PostponeCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("FastDay", result.Value.OccurrenceKind);
        Assert.Equal(1, result.Value.CyclicPhaseDayNumber);
        Assert.Equal(10, result.Value.CyclicPhaseDayTotal);
        Assert.Equal("Active", result.Value.Status);
        Assert.Equal("Postponed", occurrence.Status.ToString());
        Assert.Contains(occurrenceRepo.StoredOccurrences, x => x.Kind == FastingOccurrenceKind.FastDay && x.SequenceNumber == 21);
    }

    [Fact]
    public async Task PostponeCyclicDay_WhenActiveEatDayInMultiDayPhase_CreatesNextEatDayOccurrence() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 2, 2, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.EatDay, FixedNow, 3, 8);
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository(current: occurrence);
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            occurrenceRepo,
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new PostponeCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("EatDay", result.Value.OccurrenceKind);
        Assert.Equal(2, result.Value.CyclicPhaseDayNumber);
        Assert.Equal(2, result.Value.CyclicPhaseDayTotal);
        Assert.Equal("Active", result.Value.Status);
        Assert.Equal("Postponed", occurrence.Status.ToString());
        Assert.Contains(occurrenceRepo.StoredOccurrences, x => x.Kind == FastingOccurrenceKind.EatDay && x.SequenceNumber == 4);
    }

    [Fact]
    public async Task PostponeCyclicDay_WithDeletedUser_ReturnsAccountDeleted() {
        User user = CreateUser(UserId.New());
        user.DeleteAccount(FixedNow);
        var plan = FastingPlan.CreateCyclic(user.Id, 1, 3, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var occurrenceRepo = new InMemoryFastingOccurrenceRepository(current: occurrence);
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            occurrenceRepo,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(
            new PostponeCyclicDayCommand(user.Id.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.Equal(FastingOccurrenceStatus.Active, occurrence.Status);
        Assert.Single(occurrenceRepo.StoredOccurrences);
    }

    [Fact]
    public async Task PostponeCyclicDay_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(),
            new InMemoryFastingOccurrenceRepository(),
            CreateCurrentUserAccessService(UserId.New()),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new PostponeCyclicDayCommand(Guid.Empty, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task PostponeCyclicDay_WhenNoCurrentOccurrence_ReturnsNoActiveSession() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 1, 3, 16, 8, FixedNow, FixedNow);
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new PostponeCyclicDayCommand(userId.Value, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.NoActiveSession", result.Error.Code);
    }

    [Fact]
    public async Task PostponeCyclicDay_WhenCurrentPlanCannotBeLoaded_ReturnsNoActiveSession() {
        var userId = UserId.New();
        var occurrence = FastingOccurrence.Create(FastingPlanId.New(), userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new PostponeCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.NoActiveSession", result.Error.Code);
    }

    [Fact]
    public async Task PostponeCyclicDay_WithIntermittentPlan_ReturnsInvalidCyclicAction() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateIntermittent(userId, FastingProtocol.Fast16Eat8, 16, 8, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastingWindow, FixedNow, 1, 16);
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new PostponeCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.InvalidCyclicAction", result.Error.Code);
    }

    [Fact]
    public async Task PostponeCyclicDay_WhenOccurrenceCannotBePostponed_ReturnsInvalidCyclicAction() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateCyclic(userId, 1, 3, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        occurrence.Complete(FixedNow.AddHours(1));
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new PassthroughCurrentFastingOccurrenceRepository(occurrence),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new PostponeCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.InvalidCyclicAction", result.Error.Code);
        Assert.Contains("cannot be postponed", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PostponeCyclicDay_WhenNextDateCannotBeCalculated_ReturnsInvalidCyclicAction() {
        var userId = UserId.New();
        var now = DateTime.SpecifyKind(DateTime.MaxValue.Date, DateTimeKind.Utc);
        var plan = FastingPlan.CreateCyclic(userId, 1, 3, 16, 8, FixedNow, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 24);
        var handler = new PostponeCyclicDayCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider(now), Calendar());

        Result<FastingSessionModel> result = await handler.Handle(new PostponeCyclicDayCommand(userId.Value, occurrence.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.InvalidCyclicAction", result.Error.Code);
        Assert.Contains("later date", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

}
