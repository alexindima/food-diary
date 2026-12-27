using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Results;
using FoodDiary.Modules.Fasting.Application.Commands.ExtendActiveFasting;
using FoodDiary.Modules.Fasting.Application.Commands.ReduceActiveFastingTarget;
using FoodDiary.Modules.Fasting.Application.Commands.UpdateCurrentFastingCheckIn;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Application.Tests;

public partial class FastingFeatureTests {
    [Fact]
    public async Task DurationChanges_RejectReplaysEvenAfterReturningToTheOriginalTargetAsync() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast36, 36, FixedNow.AddHours(-30));
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow.AddHours(-30), 1, 36);
        var plans = new InMemoryFastingPlanRepository(plan);
        var occurrences = new InMemoryFastingOccurrenceRepository(occurrence);
        ICurrentUserAccessService access = CreateCurrentUserAccessService(userId);
        var reduce = new ReduceActiveFastingTargetCommandHandler(plans, occurrences, new InMemoryFastingCheckInRepository(), access, new FixedDateTimeProvider());
        var extend = new ExtendActiveFastingCommandHandler(plans, occurrences, new InMemoryFastingCheckInRepository(), access);
        var decrease = new ReduceActiveFastingTargetCommand(userId.Value, 4, occurrence.Id.Value, 0);

        Result<FastingSessionModel> reduced = await reduce.Handle(decrease, CancellationToken.None);
        ResultAssert.Success(reduced);
        Assert.Equal(32, reduced.Value.PlannedDurationHours);
        Assert.Equal(1, reduced.Value.DurationRevision);
        Result<FastingSessionModel> replay = await reduce.Handle(decrease, CancellationToken.None);
        Assert.Equal("Fasting.SessionChanged", replay.Error.Code);
        Assert.Equal(FastingOccurrenceStatus.Active, occurrence.Status);
        Assert.Equal(FastingPlanStatus.Active, plan.Status);

        var increase = new ExtendActiveFastingCommand(userId.Value, 4, occurrence.Id.Value, reduced.Value.DurationRevision);
        Result<FastingSessionModel> extended = await extend.Handle(increase, CancellationToken.None);
        ResultAssert.Success(extended);
        Assert.Equal(36, extended.Value.PlannedDurationHours);
        Assert.Equal(2, extended.Value.DurationRevision);
        Assert.Equal("Fasting.SessionChanged", (await extend.Handle(increase, CancellationToken.None)).Error.Code);
        Assert.Equal("Fasting.SessionChanged", (await reduce.Handle(decrease, CancellationToken.None)).Error.Code);
        Assert.Equal(36, occurrence.TargetHours);
        Assert.Equal(2, occurrence.DurationRevision);
    }

    [Fact]
    public async Task DurationChanges_RejectAnEarlierSessionWithTheSameRevisionAsync() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast36, 36, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 36);
        var plans = new InMemoryFastingPlanRepository(plan);
        var occurrences = new InMemoryFastingOccurrenceRepository(occurrence);
        ICurrentUserAccessService access = CreateCurrentUserAccessService(userId);
        var reduce = new ReduceActiveFastingTargetCommandHandler(plans, occurrences, new InMemoryFastingCheckInRepository(), access, new FixedDateTimeProvider());
        var extend = new ExtendActiveFastingCommandHandler(plans, occurrences, new InMemoryFastingCheckInRepository(), access);
        var oldId = Guid.NewGuid();

        var decrease = new ReduceActiveFastingTargetCommand(userId.Value, 4, oldId, 0);
        var increase = new ExtendActiveFastingCommand(userId.Value, 4, oldId, 0);
        Assert.Equal("Fasting.SessionChanged", (await reduce.Handle(decrease, CancellationToken.None)).Error.Code);
        Assert.Equal("Fasting.SessionChanged", (await extend.Handle(increase, CancellationToken.None)).Error.Code);
        Assert.Equal(36, occurrence.TargetHours);
        Assert.Equal(0, occurrence.DurationRevision);
    }

    [Fact]
    public async Task ExtendActiveFasting_WhenSessionIsActive_Succeeds() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast72, 72, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 72);
        var handler = new ExtendActiveFastingCommandHandler(new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId));

        Result<FastingSessionModel> result = await handler.Handle(
            new ExtendActiveFastingCommand(userId.Value, 24, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(72, result.Value.InitialPlannedDurationHours);
        Assert.Equal(24, result.Value.AddedDurationHours);
        Assert.Equal(96, result.Value.PlannedDurationHours);
    }

    [Fact]
    public async Task ExtendActiveFasting_WhenNoActiveSession_ReturnsFailure() {
        var userId = UserId.New();
        var handler = new ExtendActiveFastingCommandHandler(new InMemoryFastingPlanRepository(),
            new InMemoryFastingOccurrenceRepository(),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId));

        Result<FastingSessionModel> result = await handler.Handle(
            new ExtendActiveFastingCommand(userId.Value, 24, Guid.NewGuid(), 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NoActiveSession", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExtendActiveFasting_WithInvalidAdditionalHours_ReturnsValidationFailure() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast72, 72, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 72);
        var handler = new ExtendActiveFastingCommandHandler(new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId));

        Result<FastingSessionModel> result = await handler.Handle(new ExtendActiveFastingCommand(userId.Value, 0, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Equal(72, occurrence.TargetHours);
    }

    [Fact]
    public async Task ExtendActiveFasting_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new ExtendActiveFastingCommandHandler(new InMemoryFastingPlanRepository(),
            new InMemoryFastingOccurrenceRepository(),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(user: null));

        Result<FastingSessionModel> result = await handler.Handle(
            new ExtendActiveFastingCommand(Guid.Empty, 24, Guid.NewGuid(), 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task ExtendActiveFasting_WhenCurrentPlanCannotBeLoaded_ReturnsNoActiveSession() {
        var userId = UserId.New();
        var occurrence = FastingOccurrence.Create(FastingPlanId.New(), userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 72);
        var handler = new ExtendActiveFastingCommandHandler(new InMemoryFastingPlanRepository(),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId));

        Result<FastingSessionModel> result = await handler.Handle(
            new ExtendActiveFastingCommand(userId.Value, 24, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NoActiveSession", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExtendActiveFasting_WhenCurrentOccurrenceCannotBeExtended_ReturnsNoActiveSession() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast72, 72, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 72);
        occurrence.Complete(FixedNow.AddHours(1));
        var handler = new ExtendActiveFastingCommandHandler(new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId));

        Result<FastingSessionModel> result = await handler.Handle(
            new ExtendActiveFastingCommand(userId.Value, 24, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NoActiveSession", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExtendActiveFasting_WhenOccurrenceHasNoTarget_ReturnsNoActiveSession() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast72, 72, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, targetHours: null);
        var handler = new ExtendActiveFastingCommandHandler(new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId));

        Result<FastingSessionModel> result = await handler.Handle(
            new ExtendActiveFastingCommand(userId.Value, 24, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NoActiveSession", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ExtendActiveFasting_WithDeletedUser_ReturnsAccountDeleted() {
        User user = CreateUser(UserId.New());
        user.DeleteAccount(FixedNow);
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast72, 72, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow, 1, 72);
        var handler = new ExtendActiveFastingCommandHandler(new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(user));

        Result<FastingSessionModel> result = await handler.Handle(
            new ExtendActiveFastingCommand(user.Id.Value, 24, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.Equal(72, occurrence.TargetHours);
    }

    [Fact]
    public async Task ExtendActiveFasting_WithIntermittentPlan_ReturnsValidationFailure() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateIntermittent(userId, FastingProtocol.Fast16Eat8, 16, 8, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastingWindow, FixedNow, 1, 16);
        var handler = new ExtendActiveFastingCommandHandler(new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId));

        Result<FastingSessionModel> result = await handler.Handle(
            new ExtendActiveFastingCommand(userId.Value, 4, occurrence.Id.Value, 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("Only extended fasting", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ReduceActiveFastingTarget_WhenSessionIsActive_Succeeds() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast72, 72, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 72);
        var handler = new ReduceActiveFastingTargetCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new ReduceActiveFastingTargetCommand(userId.Value, 8, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(72, result.Value.InitialPlannedDurationHours);
        Assert.Equal(-8, result.Value.AddedDurationHours);
        Assert.Equal(64, result.Value.PlannedDurationHours);
        Assert.Equal("Active", result.Value.Status);
    }

    [Fact]
    public async Task ReduceActiveFastingTarget_WhenNewTargetAlreadyReached_CompletesSession() {
        var userId = UserId.New();
        DateTime now = FixedNow;
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast36, 36, now.AddHours(-30));
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, now.AddHours(-30), 1, 36);
        var handler = new ReduceActiveFastingTargetCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new ReduceActiveFastingTargetCommand(userId.Value, 8, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal("Completed", result.Value.Status);
        Assert.NotNull(result.Value.EndedAtUtc);
        Assert.Equal(FastingPlanStatus.Stopped, plan.Status);
    }

    [Fact]
    public async Task ReduceActiveFastingTarget_WithDeletedUser_ReturnsAccountDeleted() {
        User user = CreateUser(UserId.New());
        user.DeleteAccount(FixedNow);
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast72, 72, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow, 1, 72);
        var handler = new ReduceActiveFastingTargetCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new ReduceActiveFastingTargetCommand(user.Id.Value, 8, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.Equal(72, occurrence.TargetHours);
    }

    [Fact]
    public async Task ReduceActiveFastingTarget_WhenNoCurrentOccurrence_ReturnsNoActiveSession() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast72, 72, FixedNow);
        var handler = new ReduceActiveFastingTargetCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(new ReduceActiveFastingTargetCommand(userId.Value, 8, Guid.NewGuid(), 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.NoActiveSession", result.Error.Code);
    }

    [Fact]
    public async Task ReduceActiveFastingTarget_WithIntermittentPlan_ReturnsValidationFailure() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateIntermittent(userId, FastingProtocol.Fast16Eat8, 16, 8, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastingWindow, FixedNow, 1, 16);
        var handler = new ReduceActiveFastingTargetCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new ReduceActiveFastingTargetCommand(userId.Value, 12, occurrence.Id.Value, 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("Only extended fasting target", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ReduceActiveFastingTarget_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new ReduceActiveFastingTargetCommandHandler(
            new InMemoryFastingPlanRepository(),
            new InMemoryFastingOccurrenceRepository(),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(user: null),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new ReduceActiveFastingTargetCommand(Guid.Empty, 8, Guid.NewGuid(), 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task ReduceActiveFastingTarget_WhenCurrentPlanCannotBeLoaded_ReturnsNoActiveSession() {
        var userId = UserId.New();
        var occurrence = FastingOccurrence.Create(FastingPlanId.New(), userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 72);
        var handler = new ReduceActiveFastingTargetCommandHandler(
            new InMemoryFastingPlanRepository(),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new ReduceActiveFastingTargetCommand(userId.Value, 8, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NoActiveSession", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ReduceActiveFastingTarget_WithInvalidReducedHours_ReturnsValidationFailure() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast72, 72, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, 72);
        var handler = new ReduceActiveFastingTargetCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new ReduceActiveFastingTargetCommand(userId.Value, 0, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("Reduced fasting hours", result.Error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task ReduceActiveFastingTarget_WhenOccurrenceHasNoTarget_ReturnsNoActiveSession() {
        var userId = UserId.New();
        var plan = FastingPlan.CreateExtended(userId, FastingProtocol.Fast72, 72, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, userId, FastingOccurrenceKind.FastDay, FixedNow, 1, targetHours: null);
        var handler = new ReduceActiveFastingTargetCommandHandler(
            new InMemoryFastingPlanRepository(active: plan),
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            new InMemoryFastingCheckInRepository(),
            CreateCurrentUserAccessService(userId),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new ReduceActiveFastingTargetCommand(userId.Value, 8, occurrence.Id.Value, 0), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NoActiveSession", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task UpdateCurrentFastingCheckIn_WithDeletedUser_ReturnsAccountDeleted() {
        User user = CreateUser(UserId.New());
        user.DeleteAccount(FixedNow);
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast72, 72, FixedNow);
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow, 1, 72);
        var checkInRepo = new InMemoryFastingCheckInRepository();
        var handler = new UpdateCurrentFastingCheckInCommandHandler(
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            checkInRepo,
            checkInRepo,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new UpdateCurrentFastingCheckInCommand(user.Id.Value, 3, 3, 3, ["good"], "steady", occurrence.Id.Value, 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.Null(occurrence.CheckInAtUtc);
        Assert.Empty(checkInRepo.Stored);
    }

    [Fact]
    public async Task UpdateCurrentFastingCheckIn_WithMissingUserId_ReturnsInvalidToken() {
        var checkInRepo = new InMemoryFastingCheckInRepository();
        var handler = new UpdateCurrentFastingCheckInCommandHandler(
            new InMemoryFastingOccurrenceRepository(),
            checkInRepo,
            checkInRepo,
            CreateCurrentUserAccessService(user: null),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new UpdateCurrentFastingCheckInCommand(UserId: null, 3, 3, 3, ["good"], "steady", Guid.NewGuid(), 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task UpdateCurrentFastingCheckIn_WhenNoActiveSession_ReturnsFailure() {
        User user = CreateUser(UserId.New());
        var checkInRepo = new InMemoryFastingCheckInRepository();
        var handler = new UpdateCurrentFastingCheckInCommandHandler(
            new InMemoryFastingOccurrenceRepository(),
            checkInRepo,
            checkInRepo,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new UpdateCurrentFastingCheckInCommand(user.Id.Value, 3, 3, 3, ["good"], "steady", Guid.NewGuid(), 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Fasting.NoActiveSession", result.Error.Code);
        Assert.Empty(checkInRepo.Stored);
    }

    [Fact]
    public async Task UpdateCurrentFastingCheckIn_WithInvalidLevels_ReturnsValidationFailure() {
        User user = CreateUser(UserId.New());
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, FixedNow.AddHours(-1));
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow.AddHours(-1), 1, 36);
        var checkInRepo = new InMemoryFastingCheckInRepository();
        var handler = new UpdateCurrentFastingCheckInCommandHandler(
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            checkInRepo,
            checkInRepo,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new UpdateCurrentFastingCheckInCommand(user.Id.Value, 0, 3, 3, ["good"], "steady", occurrence.Id.Value, 0),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Empty(checkInRepo.Stored);
        Assert.Null(occurrence.CheckInAtUtc);
    }

    [Fact]
    public async Task UpdateCurrentFastingCheckIn_WithActiveSession_AddsCheckInAndUpdatesSession() {
        User user = CreateUser(UserId.New());
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, FixedNow.AddHours(-1));
        var occurrence = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow.AddHours(-1), 1, 36);
        AttachNavigation(occurrence, plan, user);
        var checkInRepo = new InMemoryFastingCheckInRepository();
        var handler = new UpdateCurrentFastingCheckInCommandHandler(
            new InMemoryFastingOccurrenceRepository(current: occurrence),
            checkInRepo,
            checkInRepo,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider());

        Result<FastingSessionModel> result = await handler.Handle(
            new UpdateCurrentFastingCheckInCommand(user.Id.Value, 4, 5, 3, ["tired", "focused"], "steady", occurrence.Id.Value, 0),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(FixedNow, occurrence.CheckInAtUtc);
        Assert.Single(checkInRepo.Stored);
        Assert.Equal(4, result.Value.HungerLevel);
        Assert.Equal(5, result.Value.EnergyLevel);
        Assert.Equal(["tired", "focused"], result.Value.Symptoms);
        Assert.Single(result.Value.CheckIns);
    }

    [Fact]
    public async Task CheckIn_SameClockAndValues_RejectsReplayButAppendsAtNextPositionAsync() {
        User user = CreateUser(UserId.New());
        var plan = FastingPlan.CreateExtended(user.Id, FastingProtocol.Fast36, 36, FixedNow.AddHours(-1));
        var current = FastingOccurrence.Create(plan.Id, user.Id, FastingOccurrenceKind.FastDay, FixedNow.AddHours(-1), 1, 36);
        AttachNavigation(current, plan, user);
        var history = new InMemoryFastingCheckInRepository();
        var handler = new UpdateCurrentFastingCheckInCommandHandler(
            new InMemoryFastingOccurrenceRepository(current),
            history,
            history,
            CreateCurrentUserAccessService(user),
            new FixedDateTimeProvider());
        var command = new UpdateCurrentFastingCheckInCommand(user.Id.Value, 3, 4, 5, [], "steady", current.Id.Value, 0);

        ResultAssert.Success(await handler.Handle(command, CancellationToken.None));
        Result<FastingSessionModel> replay = await handler.Handle(command, CancellationToken.None);
        ResultAssert.Failure(replay);
        Assert.Equal("Fasting.SessionChanged", replay.Error.Code);
        Assert.Single(history.Stored);

        Result<FastingSessionModel> saved = await handler.Handle(command with { ExpectedCheckInCount = 1 }, CancellationToken.None);
        ResultAssert.Success(saved);
        Assert.Multiple(
            () => Assert.Equal(2, saved.Value.CheckIns.Count),
            () => Assert.Equal(FixedNow.AddMicroseconds(1), current.CheckInAtUtc),
            () => Assert.Equal(current.CheckInAtUtc, history.Stored[1].CheckedInAtUtc),
            () => Assert.NotEqual(history.Stored[0].Id, history.Stored[1].Id));
    }
}
