using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Dietologist.Infrastructure.Persistence.Recommendations;

internal sealed class RecommendationBulkDispatchRepository(DietologistDbContext context)
    : IRecommendationBulkDispatchRepository {
    public async Task<bool> LockAndCheckContentConflictAsync(
        UserId dietologistUserId, string idempotencyKey, string text, CancellationToken cancellationToken) {
        if (context.Database.CurrentTransaction is null) {
            throw new InvalidOperationException("Bulk recommendations require an active transaction.");
        }
        // The dispatch key can resume a partial batch, but its content is fixed across all recipients.
        // Lock before reading so even two disjoint first batches cannot assign different content.
        string key = $"dietologist:recommendations:{dietologistUserId.Value:N}:{idempotencyKey}";
        await context.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", cancellationToken);
        return await (from dispatch in context.RecommendationBulkDispatches
                      join recommendation in context.Recommendations on dispatch.RecommendationId equals recommendation.Id
                      where dispatch.DietologistUserId == dietologistUserId &&
                          dispatch.IdempotencyKey == idempotencyKey && recommendation.Text != text
                      select dispatch.Id).AnyAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<RecommendationBulkDispatchReadModel>> GetExistingAsync(
        UserId dietologistUserId,
        string idempotencyKey,
        IReadOnlyCollection<UserId> clientUserIds,
        CancellationToken cancellationToken = default) {
        UserId[] clientIds = [.. clientUserIds];
        return await context.RecommendationBulkDispatches
            .AsNoTracking()
            .Where(dispatch =>
                dispatch.DietologistUserId == dietologistUserId &&
                dispatch.IdempotencyKey == idempotencyKey &&
                Enumerable.Contains(clientIds, dispatch.ClientUserId))
            .Select(dispatch => new RecommendationBulkDispatchReadModel(
                dispatch.ClientUserId.Value,
                dispatch.RecommendationId.Value))
            .ToListAsync(cancellationToken);
    }

    public async Task<RecommendationBulkDispatch> AddAsync(
        RecommendationBulkDispatch dispatch,
        CancellationToken cancellationToken = default) {
        await context.RecommendationBulkDispatches.AddAsync(dispatch, cancellationToken);
        return dispatch;
    }
}
