using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Results;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Commands.RemoveWebPushSubscription;

public sealed class RemoveWebPushSubscriptionCommandHandler(
    IWebPushSubscriptionLock subscriptionLock,
    IWebPushSubscriptionWriteRepository webPushSubscriptionRepository,
    ICurrentUserAccessService currentUserAccessService,
    IAuditLogger auditLogger)
    : ICommandHandler<RemoveWebPushSubscriptionCommand, Result> {
    public async Task<Result> Handle(RemoveWebPushSubscriptionCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        UserId userId = userIdResult.Value;
        if (string.IsNullOrWhiteSpace(command.Endpoint)) {
            return Result.Success();
        }

        await subscriptionLock.LockUserAsync(userId, cancellationToken);
        WebPushSubscription? existing = await webPushSubscriptionRepository.GetByEndpointAsync(
            command.Endpoint,
            asTracking: true,
            cancellationToken);
        if (existing is null || existing.UserId != userId) {
            return Result.Success();
        }

        if (!string.Equals(existing.GetRevision(), command.ExpectedRevision, StringComparison.Ordinal)) {
            return Result.Failure(NotificationErrors.SubscriptionChanged);
        }

        await webPushSubscriptionRepository.DeleteAsync(existing, cancellationToken);
        auditLogger.Log(
            "notifications.push-subscription.disconnected",
            userId,
            "WebPushSubscription",
            existing.Id.Value.ToString(),
            $"endpointHost={WebPushEndpointHost.Resolve(existing.Endpoint)}");
        return Result.Success();
    }
}
