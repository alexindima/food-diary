using FoodDiary.Modules.Users.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Users.Application.Commands.UpdateDesiredWeight;

public sealed class UpdateDesiredWeightCommandHandler(
    IBodyGoalLock goalLock,
    IUserContextService userContextService,
    IUserCurrentWeightProvider currentWeightProvider,
    TimeProvider? timeProvider = null)
    : ICommandHandler<UpdateDesiredWeightCommand, Result<UserDesiredWeightModel>> {
    public UpdateDesiredWeightCommandHandler(IBodyGoalLock goalLock, IUserContextService userContextService)
        : this(goalLock, userContextService, NullCurrentWeightProvider.Instance, TimeProvider.System) {
    }

    public async Task<Result<UserDesiredWeightModel>> Handle(
        UpdateDesiredWeightCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            new BodyGoalAccess(goalLock, userContextService),
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<UserDesiredWeightModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        Result<User> userResult = await userContextService.GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<UserDesiredWeightModel>(userResult.Error);
        }

        User currentUser = userResult.Value;
        if (!string.Equals(currentUser.GoalsRevision, command.ExpectedRevision, StringComparison.Ordinal)) {
            return Result.Failure<UserDesiredWeightModel>(UserErrors.GoalsChanged);
        }

        if (await WeightGoalTarget.ApplyAsync(currentUser, command.DesiredWeightKg, currentWeightProvider,
            timeProvider ?? TimeProvider.System, cancellationToken)) {
            await userContextService.UpdateUserAsync(currentUser, cancellationToken);
        }

        WeightGoal? activeGoal = currentUser.WeightGoals.SingleOrDefault(
            goal => goal.Status == WeightGoalStatus.Active);
        return Result.Success(new UserDesiredWeightModel(currentUser.DesiredWeightKg, activeGoal?.StartWeightKg, activeGoal?.StartedAtUtc, currentUser.GoalsRevision));
    }

    private sealed class NullCurrentWeightProvider : IUserCurrentWeightProvider {
        public static readonly NullCurrentWeightProvider Instance = new();

        public Task<double?> GetCurrentWeightAsync(UserId userId, DateOnly asOf, StagedBodyMeasurement? staged, CancellationToken cancellationToken = default) =>
            Task.FromResult<double?>(null);
    }
}
