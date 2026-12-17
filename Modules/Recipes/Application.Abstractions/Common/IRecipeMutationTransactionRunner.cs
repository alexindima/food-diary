namespace FoodDiary.Modules.Recipes.Application.Abstractions.Common;

public interface IRecipeMutationTransactionRunner {
    /// <summary>Flush detached image references inside the current mutation before checking shared usage.</summary>
    Task FlushImageReferencesAsync(CancellationToken cancellationToken);

    Task<T> ExecuteAsync<T>(
        Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default);
}
