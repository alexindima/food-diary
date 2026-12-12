using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Common;

public interface IDietologistInvitationCreationRepository : IDietologistInvitationWriteRepository {
    [RequiresTransaction]
    Task<DietologistInvitation?> GetForAcceptanceAsync(DietologistInvitationId id, CancellationToken cancellationToken);

    [RequiresTransaction]
    Task<DietologistInvitationStatus?> GetOpenStatusAsync(UserId clientUserId, CancellationToken cancellationToken);

    [RequiresTransaction]
    Task LockClientAsync(UserId clientUserId, CancellationToken cancellationToken);
}
