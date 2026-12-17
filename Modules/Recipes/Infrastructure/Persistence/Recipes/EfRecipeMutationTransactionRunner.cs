using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Persistence.Abstractions;

namespace FoodDiary.Modules.Recipes.Infrastructure.Persistence.Recipes;

internal sealed class EfRecipeMutationTransactionRunner(IModuleTransactionCoordinator coordinator, IUnitOfWork unitOfWork)
    : IRecipeMutationTransactionRunner {
    public Task FlushImageReferencesAsync(CancellationToken cancellationToken) {
        if (coordinator.CurrentTransaction is null) {
            throw new InvalidOperationException("Image references require the recipe mutation transaction.");
        }
        return unitOfWork.SaveChangesAsync(cancellationToken);
    }

    public Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) =>
        coordinator.ExecuteSerializableAsync(operation, cancellationToken);
}
