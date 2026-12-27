using System.Data;
using System.Diagnostics.Metrics;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace FoodDiary.Persistence.Runtime.Persistence.Shared;

internal sealed class EfReadSnapshotExecutor(SharedPersistenceDbContext context, ReadSnapshotBudgetInterceptor budgetInterceptor,
    TimeProvider timeProvider) : IReadSnapshotExecutor {
    private static readonly Meter Meter = new("FoodDiary.Persistence.ReadSnapshots");
    private static readonly Histogram<int> QueryCount = Meter.CreateHistogram<int>("fooddiary.read_snapshot.queries");
    private static readonly Histogram<double> Duration = Meter.CreateHistogram<double>("fooddiary.read_snapshot.duration", "ms");

    private CancellationToken? _activeSnapshot;

    public Guid? CurrentSnapshotId { get; private set; }

    public async Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) {
        ArgumentNullException.ThrowIfNull(operation);
        if (budget.Timeout <= TimeSpan.Zero || budget.MaximumQueries <= 0) {
            throw new ArgumentOutOfRangeException(nameof(budget));
        }
        // A composed read can dispatch a query which also needs a snapshot. Only
        // join a read-only scope opened by this executor, never a caller's write.
        if (_activeSnapshot is { } outer && budgetInterceptor.MaximumQueries is { } maximum) {
            using var nestedDeadline = new CancellationTokenSource(budget.Timeout, timeProvider);
            using var nested = CancellationTokenSource.CreateLinkedTokenSource(outer, cancellationToken, nestedDeadline.Token);
            budgetInterceptor.MaximumQueries = (int)Math.Min(maximum, (long)budgetInterceptor.QueryCount + budget.MaximumQueries);
            _activeSnapshot = nested.Token;
            try {
                return await operation(nested.Token);
            } finally {
                _activeSnapshot = outer;
                budgetInterceptor.MaximumQueries = maximum;
            }
        }
        SharedTransactionBoundary.EnsureCleanEntry(context);
        using var deadline = new CancellationTokenSource(budget.Timeout, timeProvider);
        using var bounded = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, deadline.Token);
        long started = timeProvider.GetTimestamp();
        try {
            return await context.Database.CreateExecutionStrategy().ExecuteAsync(async () => {
                budgetInterceptor.MaximumQueries = null;
                budgetInterceptor.QueryCount = 0;
                IDbContextTransaction transaction = await context.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, bounded.Token);
                await using (transaction) {
                    await context.Database.ExecuteSqlRawAsync("SET TRANSACTION READ ONLY", bounded.Token);
                    budgetInterceptor.QueryCount = 0;
                    budgetInterceptor.MaximumQueries = budget.MaximumQueries;
                    // A retry observes a new database snapshot even when the cancellation token is unchanged.
                    CurrentSnapshotId = Guid.NewGuid();
                    _activeSnapshot = bounded.Token;
                    try {
                        return await context.Session.WithTransactionAsync(transaction.GetDbTransaction(), () => operation(bounded.Token), bounded.Token);
                    } finally {
                        _activeSnapshot = null;
                        CurrentSnapshotId = null;
                    }
                }
            });
        } finally {
            budgetInterceptor.MaximumQueries = null;
            QueryCount.Record(budgetInterceptor.QueryCount);
            Duration.Record(timeProvider.GetElapsedTime(started).TotalMilliseconds);
        }
    }
}
