using FoodDiary.Modules.Users.Contracts.Common.Validation;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Commands.DeliverTestNotification;

public sealed class DeliverTestNotificationCommandHandler(
    INotificationWriter notificationWriter,
    INotificationClientRefreshService clientRefreshService,
    IUnitOfWork unitOfWork,
    IPostCommitActionQueue postCommitActionQueue)
    : ICommandHandler<DeliverTestNotificationCommand, Result> {
    public async Task<Result> Handle(DeliverTestNotificationCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(command.UserId, AuthenticationErrors.InvalidToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        UserId userId = userIdResult.Value;
        string type = command.Type is NotificationTypes.FastingCheckInReminder or NotificationTypes.EatingWindowStarted
            or NotificationTypes.FastingWindowStarted ? command.Type : NotificationTypes.FastingCompleted;
        string referenceId = NotificationTestReference.Create(type);
        NotificationIntent intent = type switch {
            NotificationTypes.FastingCheckInReminder => NotificationIntent.FastingCheckInReminder(referenceId),
            NotificationTypes.EatingWindowStarted => NotificationIntent.EatingWindowStarted(new FastingPhaseNotificationPayload("Intermittent", "EatingWindow"), referenceId),
            NotificationTypes.FastingWindowStarted => NotificationIntent.FastingWindowStarted(new FastingPhaseNotificationPayload("Intermittent", "FastingWindow"), referenceId),
            _ => NotificationIntent.FastingCompleted(new FastingPhaseNotificationPayload("Extended", "FastDay"), referenceId),
        };

        var request = new NotificationRequest(userId, intent);
        await notificationWriter.AddAsync(request, sendWebPush: true, cancellationToken);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await clientRefreshService.RefreshAsync(userId, pushChanged: true, cancellationToken);
        await postCommitActionQueue.FlushAsync(cancellationToken);
        return Result.Success();
    }
}
