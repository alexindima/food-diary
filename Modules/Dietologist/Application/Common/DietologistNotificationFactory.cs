using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Common;

internal static class DietologistNotificationFactory {
    public static NotificationRequest CreateNewRecommendation(UserId userId, string dietologistName, string? referenceId = null) =>
        new(userId, NotificationIntent.NewRecommendation(new NewRecommendationNotificationPayload(dietologistName), referenceId));
    public static NotificationRequest CreateNewRecommendationComment(UserId userId, string recommendationId, string clientUserId, bool forDietologist) =>
        new(userId, NotificationIntent.RecommendationComment(forDietologist
            ? RecommendationCommentTarget.ForDietologist(recommendationId, clientUserId)
            : RecommendationCommentTarget.ForRecipient(recommendationId)));
    public static NotificationRequest CreateNewClientTask(UserId clientUserId, Guid taskId) =>
        new(clientUserId, NotificationIntent.NewClientTask(taskId.ToString("D")));
    public static NotificationRequest CreateClientTaskCancelled(UserId clientUserId, Guid taskId) =>
        new(clientUserId, NotificationIntent.ClientTaskCancelled(taskId.ToString("D")));
    public static NotificationRequest CreateClientTaskChanged(UserId dietologistId, UserId clientUserId, Guid taskId) =>
        new(dietologistId, NotificationIntent.ClientTaskChangedForDietologist(clientUserId.Value, taskId));
    public static NotificationRequest CreateClientTaskDueSoon(UserId userId, string referenceId) =>
        new(userId, NotificationIntent.ClientTaskDueSoon(referenceId));
    public static NotificationRequest CreateInvitationReceived(UserId userId, string clientName, string referenceId) =>
        new(userId, NotificationIntent.InvitationReceived(new DietologistInvitationReceivedNotificationPayload(clientName), referenceId));
    public static NotificationRequest CreateInvitationAccepted(UserId userId, string dietologistName, string referenceId) =>
        new(userId, NotificationIntent.InvitationAccepted(new DietologistInvitationDecisionNotificationPayload(dietologistName), referenceId));
    public static NotificationRequest CreateInvitationDeclined(UserId userId, string dietologistName, string referenceId) =>
        new(userId, NotificationIntent.InvitationDeclined(new DietologistInvitationDecisionNotificationPayload(dietologistName), referenceId));
}
