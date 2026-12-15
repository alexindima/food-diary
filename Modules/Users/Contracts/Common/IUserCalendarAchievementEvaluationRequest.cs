using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserCalendarAchievementEvaluationRequest {
    [RequiresTransaction]
    Task EnqueueAsync(UserId userId, CancellationToken cancellationToken = default);
}
