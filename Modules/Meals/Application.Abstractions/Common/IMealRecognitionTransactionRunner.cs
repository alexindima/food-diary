using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Meals.Application.Abstractions.Common;

public interface IMealRecognitionTransactionRunner {
    Task<T> ExecuteSerializedAsync<T>(UserId userId, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default);

    Task LockOperationAsync(Guid recognitionId, CancellationToken cancellationToken);

    // Flush within the open transaction to capture the persisted optimistic concurrency version.
    Task<uint> FlushCreatedMealAsync(MealId mealId, UserId userId, CancellationToken cancellationToken = default);
}
