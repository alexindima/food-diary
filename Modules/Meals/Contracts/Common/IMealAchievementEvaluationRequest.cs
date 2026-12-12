using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Contracts.Common;

public interface IMealAchievementEvaluationRequest {
    [RequiresTransaction]
    Task EnqueueAsync(UserId userId, CancellationToken cancellationToken = default);
}
