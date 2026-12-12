using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Tests.Support;

[ExcludeFromCodeCoverage]
internal sealed class TestReadSnapshot : IReadSnapshotExecutor {
    public Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) => operation(cancellationToken);
}
