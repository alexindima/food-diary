using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Cycles.Application.Abstractions.Common;

public interface ICycleReadModelRepository {
    Task<CyclePrivacyReadModel?> GetPrivacyAsync(
        UserId userId,
        CancellationToken cancellationToken = default);

    Task<CycleProfileReadModel?> GetCurrentReadModelAsync(
        UserId userId,
        CancellationToken cancellationToken = default);
}
