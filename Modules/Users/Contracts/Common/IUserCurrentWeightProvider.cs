using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserCurrentWeightProvider {
    Task<double?> GetCurrentWeightAsync(UserId userId, DateOnly asOf, CancellationToken cancellationToken = default) =>
        GetCurrentWeightAsync(userId, asOf, staged: null, cancellationToken);

    Task<double?> GetCurrentWeightAsync(UserId userId, DateOnly asOf, StagedBodyMeasurement? staged, CancellationToken cancellationToken = default);
}
