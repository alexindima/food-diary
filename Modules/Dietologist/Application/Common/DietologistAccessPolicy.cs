using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Common;

public static class DietologistAccessPolicy {
    [RequiresTransaction]
    internal static async Task<Result<DietologistInvitationId>> LockRecommendationRelationshipAsync(
        IDietologistInvitationCreationRepository locks, IDietologistInvitationReadModelRepository invitations,
        UserId dietologistId, UserId clientId, Recommendation? existing, CancellationToken cancellationToken,
        bool requireMeals = false) {
        await locks.LockClientAsync(clientId, cancellationToken);
        IReadOnlyDictionary<UserId, RecommendationRecipientReadModel> recipients =
            await invitations.GetActiveRecipientsAsync(dietologistId, [clientId], cancellationToken);
        if (!recipients.TryGetValue(clientId, out RecommendationRecipientReadModel? recipient) ||
            (existing is not null && existing.InvitationId != recipient.InvitationId)) {
            return Result.Failure<DietologistInvitationId>(DietologistErrors.AccessDenied);
        }
        if (requireMeals && !recipient.Permissions.ShareMeals) {
            return Result.Failure<DietologistInvitationId>(DietologistErrors.PermissionDenied);
        }
        Error? permissionError = existing is null ? EnsureRecommendationPermission(recipient.Permissions.ToApplicationModel()) : null;
        return permissionError is null
            ? Result.Success(recipient.InvitationId)
            : Result.Failure<DietologistInvitationId>(permissionError);
    }

    [RequiresTransaction]
    internal static async Task<Result<DietologistInvitation>> LockTaskRelationshipAsync(
        IDietologistInvitationCreationRepository invitations, UserId dietologistId, UserId clientId,
        ClientTask? existingTask, CancellationToken cancellationToken) {
        // Use the same owner lock as acceptance, disconnection and revocation until the task commits.
        IReadOnlyList<DietologistInvitation> open = await invitations.GetOpenForUpdateAsync(clientId, cancellationToken);
        DietologistInvitation? active = open.SingleOrDefault(invitation =>
            invitation.Status == DietologistInvitationStatus.Accepted && invitation.ClientUserId == clientId &&
            invitation.DietologistUserId == dietologistId);
        if (active is null || (existingTask is not null && existingTask.InvitationId != active.Id)) {
            return Result.Failure<DietologistInvitation>(DietologistErrors.AccessDenied);
        }
        return Result.Success(active);
    }

    public static async Task<Result<DietologistPermissionsModel>> EnsureCanAccessClientAsync(
        IDietologistInvitationReadRepository repository,
        UserId dietologistUserId,
        UserId clientUserId,
        CancellationToken cancellationToken) {
        DietologistInvitation? invitation = await repository.GetActiveByClientAndDietologistAsync(
            clientUserId, dietologistUserId, cancellationToken);

        if (invitation is null) {
            return Result.Failure<DietologistPermissionsModel>(DietologistErrors.AccessDenied);
        }

        DietologistPermissions permissions = invitation.GetPermissions();
        return Result.Success(new DietologistPermissionsModel(
            permissions.ShareMeals,
            permissions.ShareStatistics,
            permissions.ShareWeight,
            permissions.ShareWaist,
            permissions.ShareGoals,
            permissions.ShareHydration,
            permissions.ShareProfile,
            permissions.ShareFasting));
    }

    public static async Task<Result<DietologistPermissionsModel>> EnsureCanAccessClientReadModelAsync(
        IDietologistInvitationReadModelRepository repository,
        UserId dietologistUserId,
        UserId clientUserId,
        CancellationToken cancellationToken) {
        DietologistInvitationReadModel? invitation = await repository.GetActiveByClientAndDietologistReadModelAsync(
            clientUserId, dietologistUserId, cancellationToken);

        return invitation is null
            ? Result.Failure<DietologistPermissionsModel>(DietologistErrors.AccessDenied)
            : Result.Success(invitation.Permissions.ToApplicationModel());
    }

    public static Error? EnsurePermission(DietologistPermissionsModel permissions, string category) {
        return category switch {
            "Profile" when !permissions.ShareProfile => DietologistErrors.PermissionDenied,
            "Meals" when !permissions.ShareMeals => DietologistErrors.PermissionDenied,
            "Statistics" when !permissions.ShareStatistics => DietologistErrors.PermissionDenied,
            "WeightKg" when !permissions.ShareWeight => DietologistErrors.PermissionDenied,
            "WaistCm" when !permissions.ShareWaist => DietologistErrors.PermissionDenied,
            "Goals" when !permissions.ShareGoals => DietologistErrors.PermissionDenied,
            "Hydration" when !permissions.ShareHydration => DietologistErrors.PermissionDenied,
            "Fasting" when !permissions.ShareFasting => DietologistErrors.PermissionDenied,
            "Profile" or "Meals" or "Statistics" or "WeightKg" or "WaistCm" or "Goals" or "Hydration" or "Fasting" => null,
            _ => DietologistErrors.PermissionDenied,
        };
    }

    public static bool HasAnyDashboardPermission(DietologistPermissionsModel permissions) {
        return permissions.ShareMeals ||
               permissions.ShareStatistics ||
               permissions.ShareWeight ||
               permissions.ShareWaist ||
               permissions.ShareHydration ||
               permissions.ShareFasting;
    }

    public static Error? EnsureRecommendationPermission(DietologistPermissionsModel permissions) {
        return HasAnyDashboardPermission(permissions) || permissions.ShareProfile || permissions.ShareGoals
            ? null
            : DietologistErrors.PermissionDenied;
    }

    public static DietologistPermissionsModel ToApplicationModel(this DietologistPermissionsReadModel permissions) =>
        new(
            permissions.ShareMeals,
            permissions.ShareStatistics,
            permissions.ShareWeight,
            permissions.ShareWaist,
            permissions.ShareGoals,
            permissions.ShareHydration,
            permissions.ShareProfile,
            permissions.ShareFasting);
}
