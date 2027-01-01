using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Dietologist.Presentation.Contracts.Responses;
using FoodDiary.Modules.Dietologist.Presentation.Responses;

namespace FoodDiary.Modules.Dietologist.Presentation.Mappings;

public static class DietologistHttpResponseMappings {
    extension(ClientGoalsModel model) {
        public ClientGoalsHttpResponse ToHttpResponse() =>
            new(model.Id, model.DailyCalorieTarget, model.ProteinTarget, model.FatTarget, model.CarbTarget,
                model.FiberTarget, model.WaterGoal, model.HydrationGoal, model.DesiredWeightKg,
                model.DesiredWaistCm, model.StepGoal);
    }

    extension(AttentionSignalModel model) {
        public AttentionSignalHttpResponse ToHttpResponse() =>
                new(
                    model.Id,
                    model.ClientUserId,
                    model.ClientDisplayName,
                    model.Type,
                    model.Severity,
                    model.Reason,
                    model.DetectedAtUtc,
                    model.SnoozedUntilUtc);
    }

    extension(DietologistInvitationForCurrentUserModel model) {
        public DietologistInvitationForCurrentUserHttpResponse ToHttpResponse() =>
                new(
                    model.InvitationId,
                    model.ClientUserId,
                    model.ClientEmail,
                    model.ClientFirstName,
                    model.ClientLastName,
                    model.Status,
                    model.CreatedAtUtc,
                    model.ExpiresAtUtc);
    }

    extension(DietologistRelationshipModel model) {
        public DietologistRelationshipHttpResponse ToHttpResponse() =>
                new(
                    model.InvitationId,
                    model.Status,
                    model.Email,
                    model.FirstName,
                    model.LastName,
                    model.DietologistUserId,
                    model.Permissions.ToHttpResponse(),
                    model.CreatedAtUtc,
                    model.ExpiresAtUtc,
                    model.AcceptedAtUtc);
    }

    extension(ProfileDietologistRelationshipModel model) {
        public DietologistRelationshipHttpResponse ToHttpResponse() =>
                new(
                    model.InvitationId,
                    model.Status,
                    model.Email,
                    model.FirstName,
                    model.LastName,
                    model.DietologistUserId,
                    new DietologistPermissionsHttpResponse(
                        model.Permissions.ShareMeals,
                        model.Permissions.ShareStatistics,
                        model.Permissions.ShareWeight,
                        model.Permissions.ShareWaist,
                        model.Permissions.ShareGoals,
                        model.Permissions.ShareHydration,
                        model.Permissions.ShareProfile,
                        model.Permissions.ShareFasting),
                    model.CreatedAtUtc,
                    model.ExpiresAtUtc,
                    model.AcceptedAtUtc);
    }

    extension(DietologistInfoModel model) {
        public DietologistInfoHttpResponse ToHttpResponse() =>
                new(model.InvitationId, model.DietologistUserId, model.Email,
                    model.FirstName, model.LastName,
                    model.Permissions.ToHttpResponse(), model.AcceptedAtUtc);
    }

    extension(ClientProfileModel model) {
        public ClientProfileHttpResponse ToHttpResponse() =>
            new(model.Client.ToHttpResponse(), model.TimeZoneId, model.CalendarToday,
                [.. model.Signals.Select(signal => signal.ToHttpResponse())],
                model.OpenTaskCount, model.CompletedTaskCount,
                [.. model.TaskPreview.Select(task => task.ToHttpResponse())], model.LatestReply?.ToHttpResponse());
    }

    extension(ClientSummaryModel model) {
        public ClientSummaryHttpResponse ToHttpResponse() =>
                new(model.UserId, model.Email, model.FirstName, model.LastName,
                    model.ProfileImage, model.BirthDate, model.Gender, model.HeightCm, model.ActivityLevel,
                    model.Permissions.ToHttpResponse(), model.AcceptedAtUtc, model.InvitationId,
                    [.. model.TaskPreview.Select(task => task.ToHttpResponse())], model.LatestReply?.ToHttpResponse(),
                    model.HasOverdueTasks);
    }

    extension(InvitationModel model) {
        public InvitationHttpResponse ToHttpResponse() =>
                new(model.InvitationId, model.ClientEmail, model.ClientFirstName,
                    model.ClientLastName, model.Status, model.CreatedAtUtc, model.ExpiresAtUtc);
    }

    extension(DietologistPermissionsModel permissions) {
        public DietologistPermissionsHttpResponse ToHttpResponse() =>
                new(permissions.ShareMeals, permissions.ShareStatistics, permissions.ShareWeight,
                    permissions.ShareWaist, permissions.ShareGoals, permissions.ShareHydration, permissions.ShareProfile, permissions.ShareFasting);
    }

    extension(RecommendationModel model) {
        public RecommendationHttpResponse ToHttpResponse() =>
                new(model.Id, model.DietologistUserId, model.DietologistFirstName,
                    model.DietologistLastName, model.Text, model.IsRead,
                    model.CreatedAtUtc, model.ReadAtUtc, model.CanComment, model.HasUnreadReplies,
                    model.CommentCount, model.LastCommentText, model.LastCommentAtUtc,
                    model.LastCommentAuthorUserId, model.LastCommentId,
                    model.LastClientReplyText, model.LastClientReplyAtUtc,
                    model.LinkedMealId, model.LinkedMealDate);
    }

    extension(RecommendationCommentModel model) {
        public RecommendationCommentHttpResponse ToHttpResponse() =>
                new(model.Id, model.RecommendationId, model.AuthorUserId,
                    model.AuthorFirstName, model.AuthorLastName, model.AuthorEmail,
                    model.Text, model.CreatedAtUtc);
    }

    extension(ClientTaskPlanModel model) {
        public ClientTaskPlanHttpResponse ToHttpResponse() =>
            new(model.Nearest?.ToHttpResponse(), model.HasTasks,
                model.Undated.Select(task => task.ToHttpResponse()).ToArray(),
                model.Scheduled.Select(task => task.ToHttpResponse()).ToArray());
    }

    extension(ClientTaskModel model) {
        public ClientTaskHttpResponse ToHttpResponse() =>
                new(
                    model.Id,
                    model.DietologistUserId,
                    model.ClientUserId,
                    model.Title,
                    model.Details,
                    model.DueAtUtc,
                    model.Status.ToString(),
                    model.IsOverdue,
                    model.CreatedAtUtc,
                    model.StatusChangedAtUtc,
                    model.RecommendationId,
                    model.CanChangeStatus,
                    model.DietologistFirstName,
                    model.DietologistLastName,
                    model.MealType,
                    model.RequiresPhoto,
                    model.MealDate,
                    model.LinkedMealId,
                    model.CanViewMeals,
                    model.LinkedMealDate,
                    model.DueDate,
                    model.CreatedDate,
                    model.StatusChangedDate);
    }

    extension(RecommendationTemplateModel model) {
        public RecommendationTemplateHttpResponse ToHttpResponse() =>
                new(
                    model.Id,
                    model.Name,
                    model.Text,
                    model.IsArchived,
                    model.CreatedAtUtc,
                    model.ModifiedAtUtc);
    }

    extension(BulkRecommendationResultModel model) {
        public BulkRecommendationResultHttpResponse ToHttpResponse() =>
                new(
                    model.IdempotencyKey,
                    model.Recipients.Select(recipient => new BulkRecommendationRecipientResultHttpResponse(
                        recipient.ClientUserId,
                        recipient.Succeeded,
                        recipient.RecommendationId,
                        recipient.WasAlreadyProcessed,
                        recipient.ErrorCode)).ToList());
    }
}
