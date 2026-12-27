using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Contracts.Commands.ActivatePendingBodyGoals;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Commands.ActivatePendingBodyGoals;

public sealed class ActivatePendingBodyGoalsCommandHandler(
    IBodyGoalLock goalLock,
    IUserContextService users,
    IUserCurrentWeightProvider weights,
    IUserCurrentWaistProvider waists,
    TimeProvider clock) : IRequestHandler<ActivatePendingBodyGoalsCommand, bool> {
    public async Task<bool> Handle(ActivatePendingBodyGoalsCommand request, CancellationToken cancellationToken) {
        Result<UserId> candidate = UserIdParser.Parse(request.UserId);
        if (candidate.IsFailure) {
            return false;
        }

        UserId userId = candidate.Value;
        await goalLock.LockBodyGoalsAsync(userId, cancellationToken);
        Result<User> result = await users.GetAccessibleUserAsync(userId, cancellationToken);
        if (result.IsFailure || result.Value.HealthConsentAcceptedAtUtc is null ||
            !string.Equals(result.Value.HealthConsentNoticeVersion, PrivacyNoticeVersions.Current, StringComparison.Ordinal)) {
            return false;
        }

        User user = result.Value;
        bool changed = await WeightGoalTarget.ApplyAsync(user, user.DesiredWeightKg, weights, clock, cancellationToken);
        changed |= await WaistGoalTarget.ApplyAsync(user, user.DesiredWaistCm, waists, clock, cancellationToken);
        if (changed) {
            await users.UpdateUserAsync(user, cancellationToken);
        }
        return changed;
    }
}
