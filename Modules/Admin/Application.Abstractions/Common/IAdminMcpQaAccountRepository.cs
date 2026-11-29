using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public interface IAdminMcpQaAccountRepository {
    Task<IReadOnlyList<AdminMcpQaAccount>> LockProvisioningSlotsAsync(CancellationToken cancellationToken);

    Task AddAsync(AdminMcpQaAccount account, CancellationToken cancellationToken);

    Task<AdminMcpQaAccountReadModel?> FindAsync(UserId actorUserId, Guid operationId, CancellationToken cancellationToken);

    Task<AdminMcpQaAccount?> FindForConfirmationAsync(UserId actorUserId, Guid operationId, CancellationToken cancellationToken);
}
