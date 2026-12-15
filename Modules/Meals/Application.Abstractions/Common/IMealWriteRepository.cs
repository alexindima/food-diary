using FoodDiary.Modules.Meals.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

public interface IMealWriteRepository {
    Task<Meal> AddAsync(Meal meal, CancellationToken cancellationToken = default);

    Task UpdateAsync(Meal meal, CancellationToken cancellationToken = default);

    // Project the pending graph before commit without re-reading a stale or not-yet-inserted meal.
    Task<MealProjectionReadModel> ProjectStagedAsync(Meal meal, CancellationToken cancellationToken);

    Task DeleteAsync(Meal meal, CancellationToken cancellationToken = default);
}
