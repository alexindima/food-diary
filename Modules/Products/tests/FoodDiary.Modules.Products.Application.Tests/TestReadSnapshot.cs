using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.Products.Application.Tests;

[ExcludeFromCodeCoverage]
internal sealed class TestReadSnapshot : IReadSnapshotExecutor {
    public int Calls { get; private set; }
    public CancellationToken OuterToken { get; private set; }
    public CancellationToken ReadToken { get; private set; }

    public async Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) {
        using var scope = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        Calls++;
        OuterToken = cancellationToken;
        ReadToken = scope.Token;
        return await operation(ReadToken);
    }
}
