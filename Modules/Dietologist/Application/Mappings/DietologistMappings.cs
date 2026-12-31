using FoodDiary.Modules.Dietologist.Domain.ValueObjects;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Contracts.Models;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.Entities;

namespace FoodDiary.Modules.Dietologist.Application.Mappings;

public static class DietologistMappings {
    public static DietologistPermissions ToPermissions(this DietologistPermissionsInput input) =>
        new(
            input.ShareMeals,
            input.ShareStatistics,
            input.ShareWeight,
            input.ShareWaist,
            input.ShareGoals,
            input.ShareHydration,
            input.ShareProfile,
            input.ShareFasting);

    public static DietologistPermissionsModel ToModel(this DietologistPermissions permissions) =>
        new(
            permissions.ShareMeals,
            permissions.ShareStatistics,
            permissions.ShareWeight,
            permissions.ShareWaist,
            permissions.ShareGoals,
            permissions.ShareHydration,
            permissions.ShareProfile,
            permissions.ShareFasting);

    public static DietologistPermissionsModel ToModel(this DietologistPermissionsReadModel permissions) =>
        new(
            permissions.ShareMeals,
            permissions.ShareStatistics,
            permissions.ShareWeight,
            permissions.ShareWaist,
            permissions.ShareGoals,
            permissions.ShareHydration,
            permissions.ShareProfile,
            permissions.ShareFasting);

    public static RecommendationModel ToModel(this Recommendation recommendation, DateOnly? linkedMealDate = null) =>
        new(
            recommendation.Id.Value,
            recommendation.DietologistUserId.Value,
            DietologistFirstName: null,
            DietologistLastName: null,
            recommendation.Text,
            recommendation.IsRead,
            recommendation.CreatedOnUtc,
            recommendation.ReadAtUtc,
            CanComment: recommendation.InvitationId.HasValue,
            LinkedMealId: recommendation.LinkedMealId?.Value,
            LinkedMealDate: linkedMealDate);

    public static DietologistRelationshipModel ToRelationshipModel(this DietologistInvitationReadModel invitation) =>
        new(
            invitation.InvitationId,
            invitation.Status.ToString(),
            invitation.DietologistUserEmail ?? invitation.DietologistEmail,
            invitation.DietologistFirstName,
            invitation.DietologistLastName,
            invitation.DietologistUserId,
            invitation.Permissions.ToModel(),
            invitation.CreatedAtUtc,
            invitation.ExpiresAtUtc,
            invitation.AcceptedAtUtc);

    public static DietologistInfoModel ToDietologistInfoModel(this DietologistInvitationReadModel invitation) =>
        new(
            invitation.InvitationId,
            invitation.DietologistUserId!.Value,
            invitation.DietologistUserEmail,
            invitation.DietologistFirstName,
            invitation.DietologistLastName,
            invitation.Permissions.ToModel(),
            invitation.AcceptedAtUtc!.Value);

    public static ClientSummaryModel ToClientSummaryModel(this DietologistInvitationReadModel invitation) =>
        new(
            invitation.ClientUserId,
            invitation.ClientEmail,
            invitation.Permissions.ShareProfile ? invitation.ClientFirstName : null,
            invitation.Permissions.ShareProfile ? invitation.ClientLastName : null,
            invitation.Permissions.ShareProfile ? invitation.ClientProfileImage : null,
            invitation.Permissions.ShareProfile ? invitation.ClientBirthDate : null,
            invitation.Permissions.ShareProfile ? invitation.ClientGender : null,
            invitation.Permissions.ShareProfile ? invitation.ClientHeightCm : null,
            invitation.Permissions.ShareProfile ? invitation.ClientActivityLevel?.ToString() : null,
            invitation.Permissions.ToModel(),
            invitation.AcceptedAtUtc!.Value,
            invitation.InvitationId);

    public static InvitationModel ToInvitationModel(this DietologistInvitationReadModel invitation) =>
        new(
            invitation.InvitationId,
            invitation.ClientEmail,
            invitation.ClientFirstName,
            invitation.ClientLastName,
            invitation.Status.ToString(),
            invitation.CreatedAtUtc,
            invitation.ExpiresAtUtc);

    public static DietologistInvitationForCurrentUserModel ToCurrentUserInvitationModel(
        this DietologistInvitationReadModel invitation,
        TimeProvider timeProvider,
        bool showAcceptedProfile = false) {
        bool isExpired = invitation.Status == DietologistInvitationStatus.Pending &&
            invitation.ExpiresAtUtc <= timeProvider.GetUtcNow().UtcDateTime;
        bool showProfile = (invitation.Status == DietologistInvitationStatus.Pending && !isExpired) ||
            (invitation.Status == DietologistInvitationStatus.Accepted && showAcceptedProfile);
        return new(
            invitation.InvitationId,
            invitation.ClientUserId,
            showProfile ? invitation.ClientEmail : null,
            showProfile ? invitation.ClientFirstName : null,
            showProfile ? invitation.ClientLastName : null,
            isExpired ? "Expired" : invitation.Status.ToString(),
            invitation.CreatedAtUtc,
            invitation.ExpiresAtUtc);
    }
}
