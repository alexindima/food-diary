using FoodDiary.Results;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Contracts.Commands.InitializePendingBodyGoals;

namespace FoodDiary.Modules.Users.Application.Commands.InitializePendingBodyGoals;

public sealed class InitializePendingBodyGoalsCommandHandler(IUserContextService users, TimeProvider timeProvider)
    : IRequestHandler<InitializePendingBodyGoalsCommand, bool> {
    public async Task<bool> Handle(InitializePendingBodyGoalsCommand request, CancellationToken cancellationToken) {
        Result<User> result = await users.GetAccessibleUserAsync(request.UserId, cancellationToken);
        if (result.IsFailure) {
            return false;
        }
        User user = result.Value;
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        bool changed = user.InitializePendingBodyGoals(request.Weight, request.Waist, now);
        if (changed) {
            await users.UpdateUserAsync(user, cancellationToken);
        }
        return changed;
    }
}
