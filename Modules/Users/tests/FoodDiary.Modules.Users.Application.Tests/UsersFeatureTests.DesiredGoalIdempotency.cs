using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Application.Commands.InitializePendingBodyGoals;
using FoodDiary.Modules.Users.Contracts.Commands.InitializePendingBodyGoals;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Application.Commands.UpdateDesiredWaist;
using FoodDiary.Modules.Users.Application.Commands.UpdateDesiredWeight;
using FoodDiary.Modules.Users.Application.Commands.UpdateGoals;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Enums;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Tests;

public partial class UsersFeatureTests {
    [Fact]
    public async Task StaleGoalEdits_CannotClearNewTargetsOrChangeNutritionAsync() {
        var user = User.Create("edit-conflict@example.test", "hash");
        user.UpdateGoals(waterGoal: 2000);
        string previous = user.GoalsRevision;
        user.StartWeightGoal(74, 80, DateTime.UtcNow.AddDays(-1));
        user.StartWaistGoal(88, 96, DateTime.UtcNow.AddDays(-1));
        var users = new SingleUserRepository(user);
        IBodyGoalLock ownerLock = Substitute.For<IBodyGoalLock>();
        var goals = new UpdateGoalsCommandHandler(ownerLock, users);
        var weight = new UpdateDesiredWeightCommandHandler(ownerLock, users);
        var waist = new UpdateDesiredWaistCommandHandler(ownerLock, users);
        var clear = new UpdateGoalsCommand(user.Id.Value, DailyCalorieTarget: null, ProteinTarget: null, FatTarget: null,
            CarbTarget: null, FiberTarget: null, WaterGoal: 2500, DesiredWeightKg: null, DesiredWaistCm: null,
            ExpectedRevision: previous, DesiredWeightSpecified: true, DesiredWaistSpecified: true);

        Assert.Equal(UserErrors.GoalsChanged, (await goals.Handle(clear, CancellationToken.None)).Error);
        Assert.Equal(UserErrors.GoalsChanged, (await weight.Handle(new UpdateDesiredWeightCommand(
            user.Id.Value, DesiredWeightKg: null, previous), CancellationToken.None)).Error);
        Assert.Equal(UserErrors.GoalsChanged, (await waist.Handle(new UpdateDesiredWaistCommand(
            user.Id.Value, DesiredWaistCm: null, previous), CancellationToken.None)).Error);
        Assert.Equal(WeightGoalStatus.Active, Assert.Single(user.WeightGoals).Status);
        Assert.Equal(WaistGoalStatus.Active, Assert.Single(user.WaistGoals).Status);
        Assert.Equal(2000, user.WaterGoal);
        await ownerLock.Received(3).LockBodyGoalsAsync(user.Id, CancellationToken.None);
        GoalsModel saved = ResultAssert.Success(await goals.Handle(clear with { ExpectedRevision = user.GoalsRevision }, CancellationToken.None));
        Assert.Null(saved.DesiredWeightKg);
        Assert.Null(saved.DesiredWaistCm);
        Assert.Equal(2500, saved.WaterGoal);
        Assert.Equal(user.GoalsRevision, saved.Revision);
    }

    [Fact]
    public async Task UpdateGoals_WithoutCurrentMeasurements_ReplacesAnExistingMeasuredGoalUsingItsStoredBaseline() {
        var user = User.Create("retained-goal@example.test", "hash");
        user.StartWeightGoal(65, 72.8, DateTime.UtcNow.AddDays(-1));
        user.StartWaistGoal(75, 80.5, DateTime.UtcNow.AddDays(-1));
        ResultAssert.Success(await new UpdateGoalsCommandHandler(Substitute.For<IBodyGoalLock>(), new SingleUserRepository(user)).Handle(
            new UpdateGoalsCommand(user.Id.Value, DailyCalorieTarget: null, ProteinTarget: null, FatTarget: null, CarbTarget: null, FiberTarget: null, WaterGoal: null, DesiredWeightKg: 64, DesiredWaistCm: 74, ExpectedRevision: user.GoalsRevision), CancellationToken.None));
        WeightGoal weight = user.WeightGoals.Single(goal => goal.Status == WeightGoalStatus.Active);
        WaistGoal waist = user.WaistGoals.Single(goal => goal.Status == WaistGoalStatus.Active);
        Assert.Equal(64, weight.TargetWeightKg);
        Assert.Equal(72.8, weight.StartWeightKg);
        Assert.Equal(74, waist.TargetWaistCm);
        Assert.Equal(80.5, waist.StartWaistCm);
    }

    [Fact]
    public async Task DesiredGoals_BeforeFirstMeasurement_DoNotInventAStart_ThenStartOnceMeasured() {
        var user = User.Create("pending-goal@example.test", "hash");
        var users = new SingleUserRepository(user);
        Result<UserDesiredWeightModel> weight = await new UpdateDesiredWeightCommandHandler(Substitute.For<IBodyGoalLock>(), users).Handle(new UpdateDesiredWeightCommand(user.Id.Value, 65, ExpectedRevision: user.GoalsRevision), CancellationToken.None);
        Result<UserDesiredWaistModel> waist = await new UpdateDesiredWaistCommandHandler(Substitute.For<IBodyGoalLock>(), users).Handle(new UpdateDesiredWaistCommand(user.Id.Value, 75, ExpectedRevision: user.GoalsRevision), CancellationToken.None);
        Assert.Null(ResultAssert.Success(weight).StartWeightKg);
        Assert.Null(ResultAssert.Success(waist).StartWaistCm);
        Assert.Empty(user.WeightGoals);
        Assert.Empty(user.WaistGoals);
        IUserCurrentWeightProvider weights = Substitute.For<IUserCurrentWeightProvider>();
        IUserCurrentWaistProvider waists = Substitute.For<IUserCurrentWaistProvider>();
        weights.GetCurrentWeightAsync(user.Id, Arg.Any<DateOnly>(), Arg.Any<StagedBodyMeasurement>(), CancellationToken.None)
            .Returns(call => call.Arg<StagedBodyMeasurement>().Value);
        waists.GetCurrentWaistAsync(user.Id, Arg.Any<DateOnly>(), Arg.Any<StagedBodyMeasurement>(), CancellationToken.None)
            .Returns(call => call.Arg<StagedBodyMeasurement>().Value);
        var initialize = new InitializePendingBodyGoalsCommandHandler(Substitute.For<IBodyGoalLock>(), users, TimeProvider.System, weights, waists);
        Assert.True(await initialize.Handle(new InitializePendingBodyGoalsCommand(user.Id, Guid.NewGuid(), new DateOnly(2026, 1, 1), MeasuredWeightKg.Create(72.8), MeasuredWaistCm.Create(80.5)), CancellationToken.None));
        Assert.Equal(72.8, Assert.Single(user.WeightGoals).StartWeightKg);
        Assert.Equal(80.5, Assert.Single(user.WaistGoals).StartWaistCm);
        Assert.False(await initialize.Handle(new InitializePendingBodyGoalsCommand(user.Id, Guid.NewGuid(), new DateOnly(2026, 1, 1), MeasuredWeightKg.Create(72), MeasuredWaistCm.Create(81.2)), CancellationToken.None));
        Assert.Equal(80.5, Assert.Single(user.WaistGoals).StartWaistCm);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ReapplyingPendingWeightTarget_UsesProfileAndDoesNotRestartGoal(bool updateAllGoals) {
        var user = User.Create("pending-profile@example.test", "hash");
        var users = new SingleUserRepository(user);
        user.UpdateDesiredWeight(68);
        var goals = new UpdateGoalsCommandHandler(Substitute.For<IBodyGoalLock>(), users);
        var weight = new UpdateDesiredWeightCommandHandler(Substitute.For<IBodyGoalLock>(), users);
        async Task ApplyAsync() {
            if (updateAllGoals) {
                ResultAssert.Success(await goals.Handle(new UpdateGoalsCommand(user.Id.Value,
                    DailyCalorieTarget: null, ProteinTarget: null, FatTarget: null, CarbTarget: null,
                    FiberTarget: null, WaterGoal: null, DesiredWeightKg: 68, DesiredWaistCm: null, ExpectedRevision: user.GoalsRevision), CancellationToken.None));
            } else {
                ResultAssert.Success(await weight.Handle(new UpdateDesiredWeightCommand(user.Id.Value, 68, ExpectedRevision: user.GoalsRevision), CancellationToken.None));
            }
        }

        await ApplyAsync();
        Assert.Empty(user.WeightGoals);
        user.UpdatePersonalInfo(weight: 76);
        await ApplyAsync();
        WeightGoal first = Assert.Single(user.WeightGoals);
        user.UpdatePersonalInfo(weight: 73);
        await ApplyAsync();

        Assert.Same(first, Assert.Single(user.WeightGoals));
        Assert.Multiple(
            () => Assert.Equal(76, first.StartWeightKg),
            () => Assert.Equal(68, first.TargetWeightKg),
            () => Assert.Equal(WeightGoalStatus.Active, first.Status));
    }

    [Fact]
    public async Task UpdateDesiredWeightHandler_WithUnchangedTarget_PreservesActiveGoal() {
        var user = User.Create("desired-weight-idempotent@example.com", "hash");
        WeightGoal goal = user.StartWeightGoal(72.5, 80, DateTime.UtcNow.AddDays(-1));
        var handler = new UpdateDesiredWeightCommandHandler(Substitute.For<IBodyGoalLock>(), new SingleUserRepository(user));

        Result<UserDesiredWeightModel> result = await handler.Handle(
            new UpdateDesiredWeightCommand(user.Id.Value, 72.5, ExpectedRevision: user.GoalsRevision),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Same(goal, Assert.Single(user.WeightGoals));
        Assert.Multiple(
            () => Assert.Equal(WeightGoalStatus.Active, goal.Status),
            () => Assert.Equal(goal.StartedAtUtc, result.Value.StartedAtUtc));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task RepeatedPendingWaistTarget_RecoversFromAMeasurementWithoutStartingTwice(bool allGoals) {
        var user = User.Create("repair-waist@example.test", "hash");
        user.UpdateDesiredWaist(75);
        var users = new SingleUserRepository(user);
        IUserCurrentWaistProvider measurements = Substitute.For<IUserCurrentWaistProvider>();
        measurements.GetCurrentWaistAsync(user.Id, Arg.Any<DateOnly>(), CancellationToken.None).Returns(85.0);
        for (int i = 0; i < 2; i++) {
            if (allGoals) {
                var handler = new UpdateGoalsCommandHandler(Substitute.For<IBodyGoalLock>(), users, Substitute.For<IUserCurrentWeightProvider>(), measurements);
                ResultAssert.Success(await handler.Handle(new UpdateGoalsCommand(
                    user.Id.Value, DailyCalorieTarget: null, ProteinTarget: null, FatTarget: null, CarbTarget: null,
                    FiberTarget: null, WaterGoal: null, DesiredWeightKg: null, DesiredWaistCm: 75, ExpectedRevision: user.GoalsRevision), CancellationToken.None));
            } else {
                var handler = new UpdateDesiredWaistCommandHandler(Substitute.For<IBodyGoalLock>(), users, measurements);
                ResultAssert.Success(await handler.Handle(new UpdateDesiredWaistCommand(user.Id.Value, 75, ExpectedRevision: user.GoalsRevision), CancellationToken.None));
            }
        }

        WaistGoal goal = Assert.Single(user.WaistGoals);
        Assert.Multiple(
            () => Assert.Equal(75, goal.TargetWaistCm),
            () => Assert.Equal(85, goal.StartWaistCm),
            () => Assert.Equal(WaistGoalStatus.Active, goal.Status));
        await measurements.Received(1).GetCurrentWaistAsync(user.Id, Arg.Any<DateOnly>(), CancellationToken.None);
    }

    [Fact]
    public async Task UpdateDesiredWaistHandler_WithUnchangedTarget_PreservesActiveGoal() {
        var user = User.Create("desired-waist-idempotent@example.com", "hash");
        WaistGoal goal = user.StartWaistGoal(78.5, 85, DateTime.UtcNow.AddDays(-1));
        var handler = new UpdateDesiredWaistCommandHandler(Substitute.For<IBodyGoalLock>(), new SingleUserRepository(user));

        Result<UserDesiredWaistModel> result = await handler.Handle(
            new UpdateDesiredWaistCommand(user.Id.Value, 78.5, ExpectedRevision: user.GoalsRevision),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Same(goal, Assert.Single(user.WaistGoals));
        Assert.Multiple(
            () => Assert.Equal(WaistGoalStatus.Active, goal.Status),
            () => Assert.Equal(goal.StartedAtUtc, result.Value.StartedAtUtc));
    }
}
