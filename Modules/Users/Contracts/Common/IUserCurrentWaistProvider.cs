using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserCurrentWaistProvider {
    Task<double?> GetCurrentWaistAsync(UserId userId, DateOnly asOf, CancellationToken cancellationToken = default) =>
        GetCurrentWaistAsync(userId, asOf, staged: null, cancellationToken);

    Task<double?> GetCurrentWaistAsync(UserId userId, DateOnly asOf, StagedBodyMeasurement? staged, CancellationToken cancellationToken = default);
}
