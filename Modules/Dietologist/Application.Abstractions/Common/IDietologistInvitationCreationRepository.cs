using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Common;

public interface IDietologistInvitationCreationRepository : IDietologistInvitationWriteRepository {
    [RequiresTransaction]
    Task LockClientAsync(UserId clientUserId, CancellationToken cancellationToken);
}
