using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

/// <summary>Holds the owner's repeat lock and all affected meal rows until the command commits.</summary>
public interface IMealDayRepeatStore : IWriteCapability {
    Task<IReadOnlyList<Meal>?> LockForRepeatAsync(UserId owner, IReadOnlyCollection<MealId> selected,
        DateTime targetStartUtc, DateTime targetEndUtc, CancellationToken cancellationToken);

    Task<IReadOnlyList<Meal>?> LockForUndoAsync(UserId owner, IReadOnlyCollection<MealId> created,
        CancellationToken cancellationToken);
}
