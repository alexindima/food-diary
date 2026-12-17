using FoodDiary.Modules.Products.Application.Abstractions.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Persistence.Abstractions;

namespace FoodDiary.Modules.Products.Infrastructure.Persistence.Products;

internal sealed class EfProductMutationTransactionRunner(IModuleTransactionCoordinator coordinator, IUnitOfWork unitOfWork)
    : IProductMutationTransactionRunner {
    public Task FlushImageReferencesAsync(CancellationToken cancellationToken) {
        if (coordinator.CurrentTransaction is null) {
            throw new InvalidOperationException("Image references require the product mutation transaction.");
        }
        return unitOfWork.SaveChangesAsync(cancellationToken);
    }

    public Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) =>
        coordinator.ExecuteSerializableAsync(operation, cancellationToken);
}
