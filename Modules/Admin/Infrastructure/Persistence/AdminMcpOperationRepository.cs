using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Admin.Infrastructure.Persistence;

internal sealed class AdminMcpOperationRepository(DbSet<AdminMcpOperation> operations) : IAdminMcpOperationRepository {
    public async Task AddAsync(AdminMcpOperation operation, CancellationToken cancellationToken) =>
        await operations.AddAsync(operation, cancellationToken);

    public Task<AdminMcpOperationReadModel?> FindAsync(UserId actorUserId, Guid id, CancellationToken cancellationToken) =>
        operations.AsNoTracking()
            .Where(operation => operation.Id == id && operation.ActorUserId == actorUserId)
            .Select(static operation => new AdminMcpOperationReadModel(operation.Id, operation.TargetUserId, operation.TargetEmail,
                operation.TargetWasActive, operation.TargetSecurityVersion, operation.TargetManualPremiumEndsAtUtc, operation.Reason,
                operation.PremiumEndsAtUtc, operation.ExpiresAtUtc, operation.AppliedAtUtc, operation.IsStale))
            .SingleOrDefaultAsync(cancellationToken);

    public Task<AdminMcpOperation?> FindForConfirmationAsync(UserId actorUserId, Guid id, CancellationToken cancellationToken) =>
        operations.FromSqlInterpolated($"""
            SELECT * FROM "AdminMcpOperations" WHERE "Id" = {id} AND "ActorUserId" = {actorUserId.Value} FOR UPDATE
            """).AsTracking().SingleOrDefaultAsync(cancellationToken);

    public Task<int> DeleteExpiredDraftBatchAsync(DateTimeOffset expiredOnOrBeforeUtc, int batchSize, CancellationToken cancellationToken) {
        IQueryable<AdminMcpOperation> expired = operations.Where(operation =>
            operation.AppliedAtUtc == null && operation.ExpiresAtUtc <= expiredOnOrBeforeUtc);
        IQueryable<Guid> batch = expired.OrderBy(operation => operation.ExpiresAtUtc).ThenBy(operation => operation.Id)
            .Take(batchSize).Select(operation => operation.Id);
        return expired.Where(operation => batch.Contains(operation.Id)).ExecuteDeleteAsync(cancellationToken);
    }
}
