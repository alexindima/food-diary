using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public interface IAdminMcpOperationRepository {
    Task AddAsync(AdminMcpOperation operation, CancellationToken cancellationToken);

    Task<AdminMcpOperationReadModel?> FindAsync(UserId actorUserId, Guid id, CancellationToken cancellationToken);

    Task<AdminMcpOperation?> FindForConfirmationAsync(UserId actorUserId, Guid id, CancellationToken cancellationToken);

    Task<int> DeleteExpiredDraftBatchAsync(DateTimeOffset expiredOnOrBeforeUtc, int batchSize, CancellationToken cancellationToken);
}
