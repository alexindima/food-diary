using FoodDiary.Modules.Users.Contracts.Common.Validation;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Results;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Commands.UpsertWebPushSubscription;

public sealed class UpsertWebPushSubscriptionCommandHandler(
    IWebPushSubscriptionLock subscriptionLock,
    IWebPushSubscriptionWriteRepository webPushSubscriptionRepository,
    ICurrentUserAccessService currentUserAccessService,
    IAuditLogger auditLogger)
    : ICommandHandler<UpsertWebPushSubscriptionCommand, Result> {
    public async Task<Result> Handle(UpsertWebPushSubscriptionCommand command, CancellationToken cancellationToken) {
        if (!WebPushEndpointPolicy.IsAllowed(command.Endpoint)) {
            return Result.Failure(Errors.Validation.Invalid(
                nameof(command.Endpoint),
                "Endpoint must be an absolute HTTPS web push URL."));
        }

        if (command.ExpirationTimeUtc is { } expirationTimeUtc &&
            expirationTimeUtc.Kind == DateTimeKind.Unspecified) {
            return Result.Failure(Errors.Validation.Invalid(
                nameof(command.ExpirationTimeUtc),
                "ExpirationTimeUtc timestamp kind must be specified."));
        }

        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        UserId userId = userIdResult.Value;
        await subscriptionLock.LockUserAsync(userId, cancellationToken);
        WebPushSubscription? existing = await webPushSubscriptionRepository.GetByEndpointAsync(
            command.Endpoint,
            asTracking: true,
            cancellationToken);

        if (existing is not null && existing.UserId != userId) {
            return Result.Failure(Errors.Validation.Invalid(
                nameof(command.Endpoint),
                "Endpoint cannot be registered."));
        }

        await EvictOldestSubscriptionsAsync(userId, existing, cancellationToken);

        if (existing is null) {
            var subscription = WebPushSubscription.Create(
                userId,
                command.Endpoint,
                command.P256Dh,
                command.Auth,
                command.ExpirationTimeUtc,
                command.Locale,
                command.UserAgent);

            await webPushSubscriptionRepository.AddAsync(subscription, cancellationToken);
            auditLogger.Log(
                "notifications.push-subscription.connected",
                userId,
                "WebPushSubscription",
                subscription.Id.Value.ToString(),
                $"endpointHost={WebPushEndpointHost.Resolve(command.Endpoint)};locale={command.Locale ?? "-"}");
            return Result.Success();
        }

        existing.Refresh(
            command.P256Dh,
            command.Auth,
            command.ExpirationTimeUtc,
            command.Locale,
            command.UserAgent);

        await webPushSubscriptionRepository.UpdateAsync(existing, cancellationToken);
        auditLogger.Log(
            "notifications.push-subscription.refreshed",
            userId,
            "WebPushSubscription",
            existing.Id.Value.ToString(),
            $"endpointHost={WebPushEndpointHost.Resolve(existing.Endpoint)};locale={command.Locale ?? "-"}");
        return Result.Success();
    }

    private async Task EvictOldestSubscriptionsAsync(UserId userId, WebPushSubscription? refreshing, CancellationToken cancellationToken) {
        IReadOnlyList<WebPushSubscription> subscriptions = await webPushSubscriptionRepository
            .GetByUserAsync(userId, cancellationToken);
        int countToDelete = subscriptions.Count - WebPushDeliveryLimits.MaximumSubscriptionsPerUser + (refreshing is null ? 1 : 0);
        if (countToDelete <= 0) {
            return;
        }

        WebPushSubscription[] oldest = [.. subscriptions
            .Where(subscription => subscription.Id != refreshing?.Id)
            .OrderBy(subscription => subscription.ModifiedOnUtc ?? subscription.CreatedOnUtc)
            .ThenBy(subscription => subscription.Id.Value)
            .Take(countToDelete)];
        await webPushSubscriptionRepository.DeleteRangeAsync(oldest, cancellationToken);
    }
}
