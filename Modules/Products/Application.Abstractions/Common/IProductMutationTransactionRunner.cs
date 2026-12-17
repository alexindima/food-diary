namespace FoodDiary.Modules.Products.Application.Abstractions.Common;

public interface IProductMutationTransactionRunner {
    /// <summary>Persist staged links inside the active transaction before Images queries usage.</summary>
    Task FlushImageReferencesAsync(CancellationToken cancellationToken);

    Task<T> ExecuteAsync<T>(
        Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default);
}
