namespace FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

/// <summary>Executes and saves a top-level command atomically without exposing database capabilities.</summary>
public interface IAtomicCommandExecutor {
    Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default);

    Task<T> ExecuteSerializableAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default);

    Task<T> ExecuteSerializableAsync<T>(AtomicOperation identity, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default);

    Task<T> ExecuteAsync<T>(AtomicOperation identity, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default);
}
