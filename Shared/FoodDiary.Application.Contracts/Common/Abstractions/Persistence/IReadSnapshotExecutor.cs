namespace FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

public interface IReadSnapshotExecutor {
    /// <summary>Identifies one read-only snapshot attempt, including nested reads. Null outside a snapshot.</summary>
    Guid? CurrentSnapshotId => null;

    Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default);
}
