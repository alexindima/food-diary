using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

public interface IPlannedMealReader {
    Task<PlannedMealSource?> GetSourceAsync(UserId userId, Guid planMealId, DateOnly date, CancellationToken cancellationToken);

    Task<IReadOnlyList<PlannedMealEntry>> GetEntriesAsync(
        UserId userId, DateOnly from, DateOnly to, int limit, CancellationToken cancellationToken);

    Task<PlannedProductSource?> GetProductSourceAsync(UserId userId, Guid planProductId, DateOnly date, CancellationToken cancellationToken);

    Task<IReadOnlyList<PlannedProductEntry>> GetProductEntriesAsync(
        UserId userId, DateOnly from, DateOnly to, int limit, CancellationToken cancellationToken);
}
