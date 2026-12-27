using System.Diagnostics.Metrics;
using System.Data.Common;
using System.Net;
using FoodDiary.Modules.Notifications.Infrastructure.Options;
using System.Collections.Concurrent;
using System.Text.Json;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Notifications.Domain.ValueObjects;
using FoodDiary.Modules.Notifications.Contracts.Common;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using WebPush;

namespace FoodDiary.Modules.Notifications.Infrastructure.Services;

public sealed class WebPushNotificationSender(
    IWebPushDeliveryAudienceService deliveryAudienceService,
    INotificationTextRenderer notificationTextRenderer,
    IOptions<WebPushOptions> optionsAccessor,
    IWebPushClientAdapter webPushClient,
    TimeProvider timeProvider,
    ILogger<WebPushNotificationSender> logger,
    IServiceScopeFactory? scopes = null)
    : IWebPushNotificationSender, IWebPushConfigurationProvider {
    private static readonly Meter AiMeter = new("FoodDiary.Application.Ai");
    private static readonly Counter<long> WeeklyPush = AiMeter.CreateCounter<long>("fooddiary.ai.weekly.push");

    private static void RecordWeekly(Notification notification, string outcome) {
        if (notification.Type is NotificationTypes.WeeklyNutritionAnalysisReady) {
            WeeklyPush.Add(1, new KeyValuePair<string, object?>("outcome", outcome));
        }
    }

    private const int MaximumConcurrentDeliveries = 4;
    private static readonly TimeSpan DefaultDeliveryDeadline = TimeSpan.FromSeconds(35);
    private readonly WebPushOptions _options = optionsAccessor.Value;

    internal TimeSpan DeliveryDeadline { get; init; } = DefaultDeliveryDeadline;

    public bool IsDeliveryPaused => !_options.Enabled || !IsConfigured();

    public WebPushClientConfiguration GetClientConfiguration() {
        return new WebPushClientConfiguration(!IsDeliveryPaused, _options.PublicKey);
    }

    public async Task SendAsync(Notification notification, CancellationToken cancellationToken = default) {
        WebPushDeliveryOutcome outcome = await SendBatchAsync(notification, new HashSet<Guid>(), cancellationToken);
        if (outcome.RequiresRetry || outcome.DeferredUntilUtc.HasValue) {
            throw new HttpRequestException("Web push delivery has unfinished subscriptions.");
        }
    }

    public async Task<WebPushDeliveryOutcome> SendBatchAsync(Notification notification, IReadOnlySet<Guid> completedSubscriptionIds,
        CancellationToken cancellationToken = default) {
        if (ShouldSkipForConfiguration(notification)) {
            return WebPushDeliveryOutcome.Skipped;
        }

        IReadOnlyList<WebPushDeliverySubscription> subscriptions = await deliveryAudienceService
            .GetActiveAudienceAsync(notification.UserId, notification.Type, timeProvider.GetUtcNow().UtcDateTime, cancellationToken);
        // Filter receipts before applying the dispatch limit. Older installations may have more
        // than one batch of active devices. Leave the excess unfinished until the next attempt.
        subscriptions = [.. subscriptions.Where(subscription => !completedSubscriptionIds.Contains(subscription.Id))];
        if (subscriptions.Count == 0) {
            RecordWeekly(notification, "skip_no_audience");
            return WebPushDeliveryOutcome.Skipped;
        }

        var deliveredSubscriptions = new ConcurrentBag<Guid>();
        var invalidSubscriptions = new ConcurrentBag<WebPushDeliverySubscription>();
        WeeklyAnalysisPushDecision? decision = null;
        try {
            if (notification.Type is NotificationTypes.WeeklyNutritionAnalysisReady) {
                decision = await SendWeeklyAsync(notification, subscriptions, deliveredSubscriptions, invalidSubscriptions, cancellationToken);
            } else {
                await SendToSubscriptionsAsync(notification, subscriptions, deliveredSubscriptions, invalidSubscriptions, cancellationToken);
            }
            if (!invalidSubscriptions.IsEmpty) {
                try {
                    await deliveryAudienceService.RemoveInvalidSubscriptionsAsync(notification.UserId, invalidSubscriptions, cancellationToken);
                } catch (Exception ex) when (ex is DbException or TimeoutException) {
                    logger.LogWarning("Invalid push subscription cleanup failed ({ErrorType}).", ex.GetType().Name);
                }
            }
        } catch (OperationCanceledException ex) when (cancellationToken.IsCancellationRequested && !deliveredSubscriptions.IsEmpty) {
            // Keep only provider acknowledgements. Invalid subscriptions may still need cleanup.
            throw new WebPushDeliveryInterruptedException([.. deliveredSubscriptions], ex, cancellationToken);
        } catch (Exception error) when (error is not OperationCanceledException && !deliveredSubscriptions.IsEmpty &&
            notification.Type is NotificationTypes.WeeklyNutritionAnalysisReady) {
            // A later state read failed. Preserve earlier provider receipts on the fenced retry.
            logger.LogWarning("Weekly push checks interrupted after partial delivery ({ErrorType}).", error.GetType().Name);
            return new WebPushDeliveryOutcome([.. deliveredSubscriptions], subscriptions.Count - deliveredSubscriptions.Count);
        }

        logger.LogDebug(
            "Processed web push notification {NotificationId}. Delivered={DeliveredCount}, Expired={ExpiredCount}, Attempted={AttemptedCount}.",
            notification.Id.Value,
            deliveredSubscriptions.Count,
            invalidSubscriptions.Count,
            Math.Min(subscriptions.Count, WebPushDeliveryLimits.MaximumSubscriptionsPerUser));
        Guid[] completed = [.. deliveredSubscriptions.Concat(invalidSubscriptions.Select(subscription => subscription.Id))];
        return decision is { Allowed: false }
            ? new WebPushDeliveryOutcome(completed, 0) { DeferredUntilUtc = decision.DeferredUntilUtc }
            : new WebPushDeliveryOutcome(completed, subscriptions.Count - completed.Length);
    }

    private async Task<WeeklyAnalysisPushDecision> SendWeeklyAsync(
        Notification notification, IReadOnlyList<WebPushDeliverySubscription> subscriptions,
        ConcurrentBag<Guid> delivered, ConcurrentBag<WebPushDeliverySubscription> invalid, CancellationToken token) {
        if (!Guid.TryParseExact(notification.ReferenceId, "D", out Guid reportId) || reportId == Guid.Empty) {
            RecordWeekly(notification, "skip_invalid");
            return WeeklyAnalysisPushDecision.Skip;
        }
        ArgumentNullException.ThrowIfNull(scopes);
        // Serialize this small per-owner batch. Never reuse a tracked report or the outbox transaction.
        foreach (WebPushDeliverySubscription candidate in subscriptions.Take(WebPushDeliveryLimits.MaximumSubscriptionsPerUser)) {
            token.ThrowIfCancellationRequested();
            WeeklyAnalysisPushDecision decision;
            await using (AsyncServiceScope scope = scopes.CreateAsyncScope()) {
                decision = await scope.ServiceProvider.GetRequiredService<IWeeklyAnalysisPushEligibility>()
                    .CheckAsync(notification.UserId, reportId, token);
            }
            if (!decision.Allowed) {
                RecordWeekly(notification, decision.DeferredUntilUtc.HasValue ? "deferred" : "skip_ineligible");
                return decision;
            }
            IReadOnlyList<WebPushDeliverySubscription> active = await deliveryAudienceService.GetActiveAudienceAsync(
                notification.UserId, notification.Type, timeProvider.GetUtcNow().UtcDateTime, token);
            WebPushDeliverySubscription? current = active.SingleOrDefault(subscription => subscription.Id == candidate.Id);
            if (current is null) {
                RecordWeekly(notification, "skip_subscription");
                if (active.Count == 0) {
                    return WeeklyAnalysisPushDecision.Skip;
                }
                continue;
            }
            await SendToSubscriptionsAsync(notification, [current], delivered, invalid, token);
        }
        return WeeklyAnalysisPushDecision.Send;
    }

    private bool ShouldSkipForConfiguration(Notification notification) {
        if (!IsDeliveryPaused) {
            return false;
        }

        logger.LogDebug(
            "Skipping web push notification {NotificationId} because web push is disabled or not configured.",
            notification.Id.Value);
        return true;
    }

    private async Task SendToSubscriptionsAsync(
        Notification notification,
        IReadOnlyCollection<WebPushDeliverySubscription> subscriptions,
        ConcurrentBag<Guid> deliveredSubscriptions,
        ConcurrentBag<WebPushDeliverySubscription> invalidSubscriptions,
        CancellationToken cancellationToken) {
        var vapidDetails = new VapidDetails(_options.Subject, _options.PublicKey, _options.PrivateKey);

        using var deliveryTimeout = new CancellationTokenSource(DeliveryDeadline, timeProvider);
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, deliveryTimeout.Token);
        try {
            await Parallel.ForEachAsync(
                subscriptions.Take(WebPushDeliveryLimits.MaximumSubscriptionsPerUser),
                new ParallelOptions {
                    CancellationToken = deadline.Token,
                    MaxDegreeOfParallelism = MaximumConcurrentDeliveries,
                },
                async (subscription, deliveryCancellationToken) => {
                    // A legacy row can never recover from malformed key material by retrying.
                    // Removal compares the delivered snapshot so it cannot delete a concurrent refresh.
                    if (!WebPushSubscriptionKeys.IsValid(subscription.P256Dh, subscription.Auth)) {
                        invalidSubscriptions.Add(subscription);
                        return;
                    }

                    NotificationText text = notificationTextRenderer.RenderFromPayload(
                        notification.Type,
                        notification.PayloadJson,
                        subscription.Locale);
                    string payload = BuildPayload(notification, text);
                    var pushSubscription = new PushSubscription(subscription.Endpoint, subscription.P256Dh, subscription.Auth);

                    try {
                        await webPushClient.SendNotificationAsync(
                            pushSubscription,
                            payload,
                            vapidDetails,
                            deliveryCancellationToken);
                        deliveredSubscriptions.Add(subscription.Id);
                        RecordWeekly(notification, "accepted");
                    } catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) {
                        throw;
                    } catch (OperationCanceledException) when (deadline.IsCancellationRequested) {
                        RecordWeekly(notification, "timeout");
                    } catch (WebPushException ex) when (IsExpiredSubscription(ex)) {
                        invalidSubscriptions.Add(subscription);
                        RecordWeekly(notification, "expired");
                        logger.LogInformation("Removing expired web push subscription for notification {NotificationId}.", notification.Id.Value);
                    } catch (Exception ex) {
                        int? httpStatusCode = ex switch {
                            WebPushException pushException => (int)pushException.StatusCode,
                            HttpRequestException { StatusCode: { } statusCode } => (int)statusCode,
                            _ => null,
                        };
                        RecordWeekly(notification, "failed");
                        if (notification.Type is NotificationTypes.WeeklyNutritionAnalysisReady) {
                            logger.LogWarning(
                                "Failed to send weekly web push ({ErrorType}). HttpStatusCode={HttpStatusCode}.",
                                ex.GetType().Name,
                                httpStatusCode);
                        } else {
                            logger.LogWarning(
                                "Failed to send web push notification {NotificationId} to subscription {SubscriptionId} ({ErrorType}). HttpStatusCode={HttpStatusCode}.",
                                notification.Id.Value,
                                subscription.Id,
                                ex.GetType().Name,
                                httpStatusCode);
                        }
                    }
                });
        } catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested && deadline.IsCancellationRequested) {
            logger.LogWarning(
                "Web push delivery deadline expired for notification {NotificationId}.",
                notification.Id.Value);
        }
    }

    private bool IsConfigured() {
        return !string.IsNullOrWhiteSpace(_options.Subject)
               && !string.IsNullOrWhiteSpace(_options.PublicKey)
               && !string.IsNullOrWhiteSpace(_options.PrivateKey);
    }

    private string BuildPayload(Notification notification, NotificationText text) {
        string targetUrl = ResolveClickUrl(notification);
        var payload = new {
            notification = new {
                title = text.Title,
                body = text.Body,
                tag = notification.Id.Value.ToString("N"),
                icon = "/assets/pwa/notification-icon-v20261029-192x192.png",
                badge = "/assets/pwa/notification-badge-v20261029-96x96.png",
                data = new {
                    notificationId = notification.Id.Value.ToString("D"),
                    userId = notification.UserId.Value.ToString("D"),
                    targetUrl,
                    url = targetUrl,
                    onActionClick = new {
                        @default = new {
                            operation = "navigateLastFocusedOrOpen",
                            url = targetUrl,
                        },
                    },
                    type = notification.Type,
                    referenceId = notification.ReferenceId,
                },
            },
        };

        return JsonSerializer.Serialize(payload);
    }

    private string ResolveClickUrl(Notification notification) {
        string targetUrl = ResolveUrl(notification);
        int fragmentIndex = targetUrl.IndexOf('#', StringComparison.Ordinal);
        string fragment = fragmentIndex < 0 ? string.Empty : targetUrl[fragmentIndex..];
        string path = fragmentIndex < 0 ? targetUrl : targetUrl[..fragmentIndex];
        string separator = path.Contains('?', StringComparison.Ordinal) ? "&" : "?";
        return $"{path}{separator}notificationId={notification.Id.Value:D}&notificationUserId={notification.UserId.Value:D}{fragment}";
    }

    private string ResolveUrl(Notification notification) {
        string relativePath = NotificationTargetUrlResolver.Resolve(notification.Type, notification.ReferenceId) ?? _options.DefaultUrl;

        if (Uri.TryCreate(_options.DefaultUrl, UriKind.Absolute, out Uri? absoluteBase)
            && IsAbsoluteHttpUrl(absoluteBase)
            && Uri.TryCreate(absoluteBase, relativePath, out Uri? targetUrl)) {
            return targetUrl.ToString();
        }

        return relativePath;
    }

    private static bool IsAbsoluteHttpUrl(Uri uri) =>
        uri.IsAbsoluteUri &&
        (string.Equals(uri.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) ||
         string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase));

    private static bool IsExpiredSubscription(WebPushException ex) {
        return ex.StatusCode is HttpStatusCode.Gone or HttpStatusCode.NotFound;
    }

}
