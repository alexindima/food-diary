using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Services;

internal sealed class DietologistUserContextService(
    ICurrentUserAccessService currentUserAccessService,
    IUserDietologistProfileReadService profileReadService,
    IUserClientGoalsReadService clientGoalsReadService) : IDietologistUserContextService {
    public async Task<Result<string>> GetAccessibleUserEmailAsync(
        UserId userId,
        CancellationToken cancellationToken) {
        Result<UserDietologistProfileModel> profileResult = await profileReadService.GetAccessibleProfileAsync(userId, cancellationToken);
        if (profileResult.IsFailure) {
            return Result.Failure<string>(profileResult.Error);
        }
        return profileResult.Value.Email is { } email
            ? Result.Success(email)
            : Result.Failure<string>(UserErrors.EmailRequired);
    }

    public async Task<string?> GetUserEmailByIdAsync(UserId userId, CancellationToken cancellationToken) {
        UserDietologistProfileModel? profile = await profileReadService.FindByIdAsync(userId, cancellationToken);
        return profile?.Email;
    }

    public async Task<Result<UserClientGoalsModel>> GetGoalsByIdAsync(
        UserId userId,
        CancellationToken cancellationToken) {
        Result<UserClientGoalsModel> goalsResult = await clientGoalsReadService.GetClientGoalsAsync(userId, cancellationToken);
        return goalsResult.IsFailure ? Result.Failure<UserClientGoalsModel>(DietologistErrors.AccessDenied) : goalsResult;
    }

    public Task<Result<UserDietologistProfileModel>> GetAccessibleProfileAsync(UserId userId, CancellationToken cancellationToken) =>
        profileReadService.GetAccessibleProfileAsync(userId, cancellationToken);

    public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) =>
        currentUserAccessService.EnsureCanAccessAsync(userId, cancellationToken);

    public Task<UserDietologistProfileModel?> FindByEmailAsync(string email, CancellationToken cancellationToken) =>
        profileReadService.FindByEmailAsync(email, cancellationToken);

    public Task<UserDietologistProfileModel?> FindByIdAsync(UserId userId, CancellationToken cancellationToken) =>
        profileReadService.FindByIdAsync(userId, cancellationToken);
}
