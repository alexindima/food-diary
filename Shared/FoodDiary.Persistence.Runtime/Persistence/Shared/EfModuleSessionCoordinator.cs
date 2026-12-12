using FoodDiary.Results;
using FoodDiary.Persistence.Runtime.Persistence.Locking;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Persistence.Abstractions;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Persistence.Runtime.Persistence.Shared;

internal sealed class EfModuleSessionCoordinator(SharedPersistenceDbContext context, IUnitOfWork unitOfWork) : IModuleSessionCoordinator {
    public async Task<T> ExecuteSerializedAsync<T>(
        string serializationKey,
        Func<CancellationToken, Task<T>> operation,
        CancellationToken cancellationToken = default) {
        ArgumentException.ThrowIfNullOrWhiteSpace(serializationKey);
        ArgumentNullException.ThrowIfNull(operation);
        SharedTransactionBoundary.EnsureCleanEntry(context);

        string connectionString = context.Database.GetConnectionString()
            ?? throw new InvalidOperationException("The session coordinator requires a relational connection string.");
        PostgresAdvisoryLockLease advisoryLock = await PostgresAdvisoryLockLease
            .AcquireAsync(connectionString, serializationKey, cancellationToken);
        await using (advisoryLock) {
            // SaveChanges owns its atomic transaction and retries. Never replay provider calls.
            return await SharedTransactionBoundary.ExecuteAttemptAsync(context, postCommitActionQueue: null, async () => {
                T result = await operation(cancellationToken);
                if (result is not Result { IsFailure: true }) {
                    // A completed callback may have consumed a one-use provider code. Keep the
                    // session lease through the bounded local commit even if the caller left.
                    using var commit = new CancellationTokenSource(TimeSpan.FromSeconds(15));
                    await unitOfWork.SaveChangesAsync(commit.Token);
                }
                return result;
            }, cancellationToken);
        }
    }
}
