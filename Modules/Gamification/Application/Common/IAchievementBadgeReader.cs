using FoodDiary.Modules.Gamification.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Gamification.Application.Common;

public interface IAchievementBadgeReader {
    Task<IReadOnlyList<BadgeModel>> GetBadgesAsync(UserId userId, CancellationToken cancellationToken = default);
}
