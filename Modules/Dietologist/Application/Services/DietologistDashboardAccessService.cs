using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Contracts.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Services;

public sealed class DietologistDashboardAccessService(
    IDietologistInvitationReadModelRepository invitationRepository) : IDietologistDashboardAccessService {
    public async Task<Result<DietologistDashboardAccess>> GetAccessAsync(
        UserId dietologistUserId,
        UserId clientUserId,
        CancellationToken cancellationToken = default) {
        cancellationToken.ThrowIfCancellationRequested();
        DietologistDashboardInvitationReadModel? invitation = await invitationRepository
            .GetActiveDashboardInvitationAsync(clientUserId, dietologistUserId, cancellationToken);
        if (invitation is null) {
            return Result.Failure<DietologistDashboardAccess>(DietologistErrors.AccessDenied);
        }

        if (!invitation.ShareStatistics && !invitation.ShareMeals && !invitation.ShareWeight &&
            !invitation.ShareWaist && !invitation.ShareHydration && !invitation.ShareFasting) {
            return Result.Failure<DietologistDashboardAccess>(DietologistErrors.PermissionDenied);
        }

        return Result.Success(new DietologistDashboardAccess(
            invitation.InvitationId,
            invitation.ShareStatistics,
            invitation.ShareMeals,
            invitation.ShareWeight,
            invitation.ShareWaist,
            invitation.ShareHydration,
            invitation.ShareFasting,
            NutritionGoals: invitation.ShareStatistics && invitation.ShareGoals,
            WeightGoal: invitation.ShareWeight && invitation.ShareGoals,
            WaistGoal: invitation.ShareWaist && invitation.ShareGoals,
            HydrationGoal: invitation.ShareHydration && invitation.ShareGoals));
    }

    public async Task<Result> EnsureCurrentAsync(
        UserId dietologistUserId,
        UserId clientUserId,
        DietologistDashboardAccess access,
        CancellationToken cancellationToken = default) {
        Result<DietologistDashboardAccess> result = await GetAccessAsync(dietologistUserId, clientUserId, cancellationToken);
        if (result.IsFailure) {
            return Result.Failure(result.Error);
        }

        DietologistDashboardAccess current = result.Value;
        if (current.InvitationId != access.InvitationId) {
            return Result.Failure(DietologistErrors.AccessDenied);
        }

        // Newly granted sections are available on the next request only.
        bool reduced = (access.Statistics && !current.Statistics) ||
                       (access.Meals && !current.Meals) ||
                       (access.Weight && !current.Weight) ||
                       (access.Waist && !current.Waist) ||
                       (access.Hydration && !current.Hydration) ||
                       (access.Fasting && !current.Fasting) ||
                       (access.NutritionGoals && !current.NutritionGoals) ||
                       (access.WeightGoal && !current.WeightGoal) ||
                       (access.WaistGoal && !current.WaistGoal) ||
                       (access.HydrationGoal && !current.HydrationGoal);
        return reduced ? Result.Failure(DietologistErrors.PermissionDenied) : Result.Success();
    }
}
