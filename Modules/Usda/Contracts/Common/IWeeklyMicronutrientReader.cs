using FoodDiary.Modules.Usda.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Usda.Contracts.Common;

public interface IWeeklyMicronutrientReader {
    // Called in the authorized owner's read snapshot. Missing day/metric pairs are unknown, not zero.
    Task<IReadOnlyList<WeeklyMicronutrientDay>> ReadAsync(UserId owner, DateTime startUtc, DateTime endUtc,
        TimeZoneInfo zone, CancellationToken cancellationToken);
}
