using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Contracts.Common;

public interface IAnalysisMealReader {
    // Null means the complete period could not be represented within the read limits.
    Task<IReadOnlyList<AnalysisMeal>?> ReadAsync(UserId owner, DateTime startUtc, DateTime endUtc, CancellationToken cancellationToken);
}
