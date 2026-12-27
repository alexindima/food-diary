using FoodDiary.Modules.Users.Application.Mappings;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Application.Common;

using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Users.Application.Commands.UpdateGoals;

public sealed class UpdateGoalsCommandHandler(
    IBodyGoalLock goalLock,
    IUserContextService userContextService,
    IUserCurrentWeightProvider currentWeightProvider,
    IUserCurrentWaistProvider currentWaistProvider,
    TimeProvider? timeProvider = null)
    : ICommandHandler<UpdateGoalsCommand, Result<GoalsModel>> {
    public UpdateGoalsCommandHandler(IBodyGoalLock goalLock, IUserContextService userContextService)
        : this(goalLock, userContextService, NullCurrentWeightProvider.Instance, NullCurrentWaistProvider.Instance, TimeProvider.System) {
    }

    public async Task<Result<GoalsModel>> Handle(UpdateGoalsCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            new BodyGoalAccess(goalLock, userContextService),
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<GoalsModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        Result<User> userResult = await userContextService.GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<GoalsModel>(userResult.Error);
        }

        User currentUser = userResult.Value;
        if (!string.Equals(currentUser.GoalsRevision, command.ExpectedRevision, StringComparison.Ordinal)) {
            return Result.Failure<GoalsModel>(UserErrors.GoalsChanged);
        }

        try {
            currentUser.UpdateGoals(new UserGoalUpdate(
                DailyCalorieTarget: command.DailyCalorieTarget,
                ProteinTarget: command.ProteinTarget,
                FatTarget: command.FatTarget,
                CarbTarget: command.CarbTarget,
                FiberTarget: command.FiberTarget,
                WaterGoal: command.WaterGoal,
                DesiredWeightKg: null,
                DesiredWaistCm: null,
                CalorieCyclingEnabled: command.CalorieCyclingEnabled,
                MondayCalories: command.MondayCalories,
                TuesdayCalories: command.TuesdayCalories,
                WednesdayCalories: command.WednesdayCalories,
                ThursdayCalories: command.ThursdayCalories,
                FridayCalories: command.FridayCalories,
                SaturdayCalories: command.SaturdayCalories,
                SundayCalories: command.SundayCalories,
                ScaleMacrosWithCalories: command.ScaleMacrosWithCalories));

            if (command.DesiredWeightKg.HasValue || command.DesiredWeightSpecified) {
                await WeightGoalTarget.ApplyAsync(currentUser, command.DesiredWeightKg, currentWeightProvider,
                    timeProvider ?? TimeProvider.System, cancellationToken);
            }

            if (command.DesiredWaistCm.HasValue || command.DesiredWaistSpecified) {
                await WaistGoalTarget.ApplyAsync(currentUser, command.DesiredWaistCm, currentWaistProvider,
                    timeProvider ?? TimeProvider.System, cancellationToken);
            }
        } catch (ArgumentOutOfRangeException ex) {
            return Result.Failure<GoalsModel>(
                Errors.Validation.Invalid(ex.ParamName ?? nameof(UpdateGoalsCommand), ex.Message));
        }

        await userContextService.UpdateUserAsync(currentUser, cancellationToken);

        return Result.Success(currentUser.ToGoalsModel());
    }

    private sealed class NullCurrentWeightProvider : IUserCurrentWeightProvider {
        public static readonly NullCurrentWeightProvider Instance = new();

        public Task<double?> GetCurrentWeightAsync(UserId userId, DateOnly asOf, StagedBodyMeasurement? staged, CancellationToken cancellationToken = default) =>
            Task.FromResult<double?>(null);
    }

    private sealed class NullCurrentWaistProvider : IUserCurrentWaistProvider {
        public static readonly NullCurrentWaistProvider Instance = new();

        public Task<double?> GetCurrentWaistAsync(UserId userId, DateOnly asOf, StagedBodyMeasurement? staged, CancellationToken cancellationToken = default) =>
            Task.FromResult<double?>(null);
    }
}
