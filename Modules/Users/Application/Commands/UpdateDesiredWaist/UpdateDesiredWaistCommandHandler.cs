using FoodDiary.Modules.Users.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Enums;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Users.Application.Commands.UpdateDesiredWaist;

public sealed class UpdateDesiredWaistCommandHandler(
    IBodyGoalLock goalLock,
    IUserContextService userContextService,
    IUserCurrentWaistProvider currentWaistProvider,
    TimeProvider? timeProvider = null)
    : ICommandHandler<UpdateDesiredWaistCommand, Result<UserDesiredWaistModel>> {
    public UpdateDesiredWaistCommandHandler(IBodyGoalLock goalLock, IUserContextService userContextService)
        : this(goalLock, userContextService, NullCurrentWaistProvider.Instance, TimeProvider.System) {
    }

    public async Task<Result<UserDesiredWaistModel>> Handle(
        UpdateDesiredWaistCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            new BodyGoalAccess(goalLock, userContextService),
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<UserDesiredWaistModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        Result<User> userResult = await userContextService.GetAccessibleUserAsync(userId, cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<UserDesiredWaistModel>(userResult.Error);
        }

        User currentUser = userResult.Value;
        if (!string.Equals(currentUser.GoalsRevision, command.ExpectedRevision, StringComparison.Ordinal)) {
            return Result.Failure<UserDesiredWaistModel>(UserErrors.GoalsChanged);
        }

        if (await WaistGoalTarget.ApplyAsync(currentUser, command.DesiredWaistCm, currentWaistProvider,
            timeProvider ?? TimeProvider.System, cancellationToken)) {
            await userContextService.UpdateUserAsync(currentUser, cancellationToken);
        }

        WaistGoal? activeGoal = currentUser.WaistGoals.SingleOrDefault(
            goal => goal.Status == WaistGoalStatus.Active);
        return Result.Success(new UserDesiredWaistModel(currentUser.DesiredWaistCm, activeGoal?.StartWaistCm, activeGoal?.StartedAtUtc, currentUser.GoalsRevision));
    }

    private sealed class NullCurrentWaistProvider : IUserCurrentWaistProvider {
        public static readonly NullCurrentWaistProvider Instance = new();

        public Task<double?> GetCurrentWaistAsync(UserId userId, DateOnly asOf, StagedBodyMeasurement? staged, CancellationToken cancellationToken = default) =>
            Task.FromResult<double?>(null);
    }
}
