using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Common;

public interface IUserProfileReadService {
    Task<Result<UserModel>> GetUserAsync(UserId userId, CancellationToken cancellationToken);
    Task<Result<GoalsModel>> GetGoalsAsync(UserId userId, CancellationToken cancellationToken);
    Task<Result<UserDesiredWeightModel>> GetDesiredWeightAsync(UserId userId, CancellationToken cancellationToken);
    Task<Result<IReadOnlyList<WeightGoalHistoryModel>>> GetWeightGoalHistoryAsync(UserId userId, CancellationToken cancellationToken);
    Task<Result<UserDesiredWaistModel>> GetDesiredWaistAsync(UserId userId, CancellationToken cancellationToken);
    Task<Result<IReadOnlyList<WaistGoalHistoryModel>>> GetWaistGoalHistoryAsync(UserId userId, CancellationToken cancellationToken);
    Task<Result<WeightHistoryProfileModel>> GetWeightHistoryProfileAsync(UserId userId, CancellationToken cancellationToken);
    Task<Result<WaistHistoryProfileModel>> GetWaistHistoryProfileAsync(UserId userId, CancellationToken cancellationToken);
    Task<Result<UserNotificationPreferencesModel>> GetNotificationPreferencesAsync(UserId userId, CancellationToken cancellationToken);
}
