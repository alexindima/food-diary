using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.Admin.Application.Tests.Admin;

[ExcludeFromCodeCoverage]
internal sealed class AiReportTestSnapshot : IReadSnapshotExecutor {
    public Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) => operation(cancellationToken);
}
