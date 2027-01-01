using FoodDiary.Modules.Notifications.Domain.ValueObjects.Ids;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Audit.Contracts.Common.Abstractions.Audit;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Application.Services;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Tests;

[ExcludeFromCodeCoverage]
public partial class NotificationsFeatureTests {
    private static NotificationReadModel ToReadModel(Notification notification) =>
        new(notification.Id.Value, notification.Type, notification.ReferenceId, notification.PayloadJson, notification.IsRead, notification.CreatedOnUtc);

    private static WebPushSubscriptionReadModel ToReadModel(WebPushSubscription subscription) =>
        new(subscription.Endpoint, subscription.ExpirationTimeUtc, subscription.Locale, subscription.UserAgent, subscription.CreatedOnUtc, subscription.ModifiedOnUtc, subscription.GetRevision());
    private static User CreateUser(UserId? id = null, string email = "notifications@example.com") {
        var user = User.Create(email, "hash");
        if (id is not null) {
            typeof(User).GetProperty(nameof(User.Id))!.SetValue(user, id);
        }

        return user;
    }

    private static User CreateDeletedUser(UserId id) {
        User user = CreateUser(id, "deleted-notifications@example.com");
        user.DeleteAccount(DateTime.UtcNow);
        return user;
    }

    private static IUnitOfWork CreateUnitOfWork() {
        IUnitOfWork unitOfWork = Substitute.For<IUnitOfWork>();
        unitOfWork.SaveChangesAsync(Arg.Any<CancellationToken>()).Returns(Task.CompletedTask);
        return unitOfWork;
    }

    private static RecordingPostCommitActionQueue CreatePostCommitActionQueue() => new();

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryNotificationRepository : INotificationRepository, INotificationInboxReader, INotificationInboxWriter {
        private readonly List<Notification> _notifications = [];
        public IReadOnlyList<Notification> Notifications => _notifications;
        public bool MarkAllReadCalled { get; private set; }
        public bool DeleteExpiredBatchCalled { get; private set; }
        public IReadOnlyCollection<string> TransientTypes { get; private set; } = [];
        public DateTime TransientReadOlderThanUtc { get; private set; }
        public DateTime TransientUnreadOlderThanUtc { get; private set; }
        public DateTime StandardReadOlderThanUtc { get; private set; }
        public DateTime StandardUnreadOlderThanUtc { get; private set; }
        public int BatchSize { get; private set; }
        public int DeleteExpiredBatchResult { get; init; }
        public CancellationToken DeleteExpiredBatchCancellationToken { get; private set; }

        public void Seed(Notification notification) => _notifications.Add(notification);

        private IEnumerable<Notification> Visible(UserId userId, string? excludedType) =>
            _notifications.Where(n => n.UserId == userId && !string.Equals(n.Type, excludedType, StringComparison.Ordinal));

        public Task<IReadOnlyList<Guid>> GetUnreadTaskIdsAsync(
            UserId owner, string? excludedType, Guid taskId, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<Guid>>([.. Visible(owner, excludedType)
                .Where(n => !n.IsRead &&
                    ((n.Type is NotificationTypes.NewClientTask && string.Equals(n.ReferenceId, taskId.ToString("D"), StringComparison.Ordinal)) ||
                     (n.Type is NotificationTypes.ClientTaskDueSoon && ClientTaskReminderTarget.Parse(n.ReferenceId)?.TaskId == taskId)))
                .OrderByDescending(n => n.CreatedOnUtc).ThenByDescending(n => n.Id.Value).Take(50).Select(n => n.Id.Value)]);

        public Task<NotificationBadgeSummary> GetUnreadBadgeAsync(UserId owner, string? excludedType, CancellationToken cancellationToken) =>
            Task.FromResult(new NotificationBadgeSummary(Visible(owner, excludedType).Count(n => !n.IsRead), 0));

        public Task<NotificationInboxSummary> GetSummaryAsync(
            UserId owner, string? excludedType, string? category, CancellationToken cancellationToken) {
            var counts = NotificationCategories.All.ToDictionary(key => key, _ => 0, StringComparer.Ordinal);
            Notification[] visible = [.. Visible(owner, excludedType)];
            foreach (Notification item in visible.Where(item => !item.IsRead)) {
                counts[NotificationCategories.Resolve(item.Type)]++;
            }
            return Task.FromResult(new NotificationInboxSummary(visible.Length, 0, counts) {
                CategorySnapshot = category is null ? null : NotificationInboxSummary.ForCategory(
                    category, visible.Count(n => string.Equals(NotificationCategories.Resolve(n.Type), category, StringComparison.Ordinal)), 0),
            });
        }

        public Task<IReadOnlyList<NotificationReadModel>> GetPageAsync(
            UserId owner, string? excludedType, string? category, bool unreadOnly, NotificationPageCursor? cursor,
            int limit, CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<NotificationReadModel>>([.. Visible(owner, excludedType)
                .Where(n => (!unreadOnly || !n.IsRead) &&
                    (category is null || string.Equals(NotificationCategories.Resolve(n.Type), category, StringComparison.Ordinal)) &&
                    (cursor is null || n.CreatedOnUtc < cursor.CreatedAtUtc ||
                        (n.CreatedOnUtc == cursor.CreatedAtUtc && n.Id.Value.CompareTo(cursor.Id) < 0)))
                .OrderByDescending(n => n.CreatedOnUtc).ThenByDescending(n => n.Id.Value).Take(limit).Select(ToReadModel)]);

        public async Task<bool> TryMarkReadAsync(
            UserId owner, string? excludedType, string? category, string? snapshot, CancellationToken cancellationToken) {
            string? scope = category is not null && snapshot?.StartsWith(category + ".", StringComparison.Ordinal) == true ? category : null;
            NotificationInboxSummary current = await GetSummaryAsync(owner, excludedType, scope, cancellationToken);
            if (snapshot is not null && !string.Equals(snapshot, current.Snapshot, StringComparison.Ordinal)) {
                return false;
            }
            MarkAllReadCalled = true;
            foreach (Notification item in Visible(owner, excludedType).Where(n =>
                category is null || string.Equals(category, NotificationCategories.Resolve(n.Type), StringComparison.Ordinal))) {
                item.MarkAsRead();
            }
            return true;
        }

        public Task<Notification?> GetByIdAsync(NotificationId id, bool asTracking = false, CancellationToken ct = default) =>
            Task.FromResult(_notifications.FirstOrDefault(n => n.Id == id));

        public Task<Notification> AddAsync(Notification notification, CancellationToken ct = default) {
            _notifications.Add(notification);
            return Task.FromResult(notification);
        }

        public Task UpdateAsync(Notification notification, CancellationToken ct = default) => Task.CompletedTask;

        public Task<bool> ExistsAsync(UserId userId, string type, string referenceId, CancellationToken ct = default) =>
            Task.FromResult(_notifications.Any(n => n.UserId == userId && string.Equals(n.Type, type, StringComparison.Ordinal) && string.Equals(n.ReferenceId, referenceId, StringComparison.Ordinal)));

        public Task<int> GetVisibleUnreadCountAsync(UserId userId, string? excludedType, CancellationToken ct = default) =>
            Task.FromResult(_notifications.Count(n => n.UserId == userId && !n.IsRead && !string.Equals(n.Type, excludedType, StringComparison.Ordinal)));

        public Task MarkAllReadAsync(UserId userId, CancellationToken ct = default) {
            MarkAllReadCalled = true;
            foreach (Notification? notification in _notifications.Where(n => n.UserId == userId)) {
                notification.MarkAsRead();
            }

            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<Notification>> GetByUserAsync(UserId userId, int limit = 50, CancellationToken ct = default) {
            var items = _notifications.Where(n => n.UserId == userId).Take(limit).ToList();
            return Task.FromResult<IReadOnlyList<Notification>>(items);
        }

        public Task<IReadOnlyList<NotificationReadModel>> GetByUserReadModelsAsync(UserId userId, string? excludedType, int limit = 50, CancellationToken ct = default) {
            var items = _notifications.Where(n => n.UserId == userId && !string.Equals(n.Type, excludedType, StringComparison.Ordinal)).Take(limit).Select(ToReadModel).ToList();
            return Task.FromResult<IReadOnlyList<NotificationReadModel>>(items);
        }

        public Task<int> DeleteExpiredBatchAsync(
            IReadOnlyCollection<string> transientTypes,
            DateTime transientReadOlderThanUtc,
            DateTime transientUnreadOlderThanUtc,
            DateTime standardReadOlderThanUtc,
            DateTime standardUnreadOlderThanUtc,
            int batchSize,
            CancellationToken cancellationToken = default) {
            DeleteExpiredBatchCalled = true;
            TransientTypes = transientTypes;
            TransientReadOlderThanUtc = transientReadOlderThanUtc;
            TransientUnreadOlderThanUtc = transientUnreadOlderThanUtc;
            StandardReadOlderThanUtc = standardReadOlderThanUtc;
            StandardUnreadOlderThanUtc = standardUnreadOlderThanUtc;
            BatchSize = batchSize;
            DeleteExpiredBatchCancellationToken = cancellationToken;
            return Task.FromResult(DeleteExpiredBatchResult);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingNotificationWebPushOutbox : INotificationWebPushOutbox {
        public List<NotificationId> NotificationIds { get; } = [];

        public Task EnqueueAsync(NotificationId notificationId, CancellationToken cancellationToken = default) {
            NotificationIds.Add(notificationId);
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingNotificationPusher : INotificationPusher {
        public Guid? UnreadCountUserId { get; private set; }
        public int? UnreadCount { get; private set; }
        public Guid? NotificationsChangedUserId { get; private set; }

        public Task PushUnreadCountAsync(Guid userId, int count, CancellationToken cancellationToken = default) {
            UnreadCountUserId = userId;
            UnreadCount = count;
            return Task.CompletedTask;
        }

        public Task PushNotificationsChangedAsync(Guid userId, CancellationToken cancellationToken = default) {
            NotificationsChangedUserId = userId;
            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingPostCommitActionQueue : IPostCommitActionQueue {
        public void Discard() { }
        private readonly List<Func<CancellationToken, Task>> _actions = [];

        public bool HasActions => _actions.Count > 0;

        public void Enqueue(string actionName, Func<CancellationToken, Task> action) => _actions.Add(action);

        public async Task FlushAsync(CancellationToken cancellationToken = default) {
            Func<CancellationToken, Task>[] pendingActions = [.. _actions];
            _actions.Clear();

            foreach (Func<CancellationToken, Task> action in pendingActions) {
                await action(cancellationToken).ConfigureAwait(false);
            }
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class InMemoryWebPushSubscriptionRepository(
        IReadOnlyList<WebPushSubscription>? subscriptions = null)
        : IWebPushSubscriptionRepository {
        private readonly List<WebPushSubscription> _subscriptions = subscriptions?.ToList() ?? [];

        public IReadOnlyList<WebPushSubscription> Subscriptions => _subscriptions;
        public List<string> DeletedEndpoints { get; } = [];
        public int EndpointLookupCount { get; private set; }
        public int UpdateCallCount { get; private set; }

        public Task<WebPushSubscription?> GetByEndpointAsync(
            string endpoint,
            bool asTracking = false,
            CancellationToken cancellationToken = default) {
            EndpointLookupCount++;
            return Task.FromResult<WebPushSubscription?>(_subscriptions.FirstOrDefault(subscription => string.Equals(subscription.Endpoint, endpoint, StringComparison.Ordinal)));
        }

        public Task<bool> HasActiveAsync(UserId userId, DateTime utcNow, CancellationToken cancellationToken) =>
            Task.FromResult(_subscriptions.Any(s => s.UserId == userId && (s.ExpirationTimeUtc is null || s.ExpirationTimeUtc > utcNow)));

        public Task<IReadOnlyList<WebPushSubscription>> GetByUserAsync(
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<WebPushSubscription>>(
                _subscriptions.Where(subscription => subscription.UserId == userId).ToList());

        public Task<IReadOnlyList<WebPushSubscriptionReadModel>> GetByUserReadModelsAsync(
            UserId userId,
            CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<WebPushSubscriptionReadModel>>(
                [.. _subscriptions.Where(subscription => subscription.UserId == userId).Select(ToReadModel)]);

        public Task<WebPushSubscription> AddAsync(
            WebPushSubscription subscription,
            CancellationToken cancellationToken = default) {
            _subscriptions.Add(subscription);
            return Task.FromResult(subscription);
        }

        public Task UpdateAsync(WebPushSubscription subscription, CancellationToken cancellationToken = default) {
            UpdateCallCount++;
            return Task.CompletedTask;
        }

        public Task DeleteAsync(WebPushSubscription subscription, CancellationToken cancellationToken = default) {
            DeletedEndpoints.Add(subscription.Endpoint);
            _subscriptions.Remove(subscription);
            return Task.CompletedTask;
        }

        public Task DeleteRangeAsync(
            IReadOnlyCollection<WebPushSubscription> subscriptionsToDelete,
            CancellationToken cancellationToken = default) {
            foreach (WebPushSubscription subscription in subscriptionsToDelete) {
                DeletedEndpoints.Add(subscription.Endpoint);
                _subscriptions.Remove(subscription);
            }

            return Task.CompletedTask;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingNotificationTestScheduler(Result<ScheduledNotificationData> result) : INotificationTestScheduler {
        public RecordingNotificationTestScheduler(ScheduledNotificationData scheduled)
            : this(Result.Success(scheduled)) {
        }

        public bool WasCalled { get; private set; }
        public Guid UserId { get; private set; }
        public int DelaySeconds { get; private set; }
        public string Type { get; private set; } = string.Empty;

        public Task<Result<ScheduledNotificationData>> ScheduleAsync(
            Guid userId,
            int delaySeconds,
            string type,
            CancellationToken cancellationToken) {
            WasCalled = true;
            UserId = userId;
            DelaySeconds = delaySeconds;
            Type = type;
            return Task.FromResult(result);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class StaticWebPushConfigurationProvider(WebPushClientConfiguration configuration) : IWebPushConfigurationProvider {
        public WebPushClientConfiguration GetClientConfiguration() => configuration;
    }

    private static ICurrentUserAccessService CreateCurrentUserAccessService(User user) {
        ICurrentUserAccessService service = Substitute.For<ICurrentUserAccessService>();
        Error? error = user.DeletedAt is null ? null : UserAuthenticationErrors.AccountDeleted;
        service
            .EnsureCanAccessAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                UserId id = call.Arg<UserId>();
                return Task.FromResult(user.Id == id ? error : AuthenticationErrors.InvalidToken);
            });
        return service;
    }

    private static IUserNotificationProfileService CreateNotificationPreferencesService(User user) {
        var repository = new SingleUserRepository(user);
        return new UserNotificationProfileService(repository, repository);
    }

    private static INotificationUserContextService CreateNotificationUserContextService(User user) =>
        new NotificationUserContextService(CreateNotificationProfileService(user));

    private static ICurrentUserAccessService CreateNotificationUserAccessService(User user) =>
        new SingleUserRepository(user);

    private static IUserNotificationProfileReadService CreateNotificationProfileService(User user) {
        IUserNotificationProfileReadService profiles = Substitute.For<IUserNotificationProfileReadService>();
        if (user.DeletedAt is not null) {
            profiles.GetAsync(user.Id, Arg.Any<CancellationToken>())
                .Returns(Result.Failure<UserNotificationProfileModel>(UserAuthenticationErrors.AccountDeleted));
            return profiles;
        }
        profiles.GetAsync(user.Id, Arg.Any<CancellationToken>()).Returns(Result.Success(new UserNotificationProfileModel(
            user.Id, user.HasPassword, user.Language, user.PushNotificationsEnabled, user.FastingPushNotificationsEnabled,
            user.SocialPushNotificationsEnabled, user.FastingCheckInReminderHours, user.FastingCheckInFollowUpReminderHours)));
        return profiles;
    }

    [ExcludeFromCodeCoverage]
    private sealed class SingleUserRepository(User user) : IUserRepository, ICurrentUserAccessService {
        public Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByEmailIncludingDeletedAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByIdAsync(UserId id, CancellationToken cancellationToken = default) => Task.FromResult<User?>(user.Id == id ? user : null);

        public Task<Result<User>> GetAccessibleUserAsync(UserId userId, CancellationToken cancellationToken) {
            User? foundUser = user.Id == userId ? user : null;
            if (foundUser is null) {
                return Task.FromResult(Result.Failure<User>(AuthenticationErrors.InvalidToken));
            }

            if (foundUser.DeletedAt is not null) {
                return Task.FromResult(Result.Failure<User>(UserAuthenticationErrors.AccountDeleted));
            }

            return Task.FromResult(Result.Success(foundUser));
        }

        public async Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
            Result<User> result = await GetAccessibleUserAsync(userId, cancellationToken).ConfigureAwait(false);
            return result.IsFailure ? result.Error : null;
        }

        public Task<User?> GetByIdIncludingDeletedAsync(UserId id, CancellationToken cancellationToken = default) => Task.FromResult<User?>(user.Id == id ? user : null);
        public Task<User?> GetByTelegramUserIdAsync(long telegramUserId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User?> GetByTelegramUserIdIncludingDeletedAsync(long telegramUserId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<(IReadOnlyList<User> Items, int TotalItems)> GetPagedAsync(string? search, int page, int limit, bool includeDeleted, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<(int TotalUsers, int ActiveUsers, int PremiumUsers, int DeletedUsers, IReadOnlyList<User> RecentUsers)> GetAdminDashboardSummaryAsync(int recentLimit, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyList<Role>> GetRolesByNamesAsync(IReadOnlyList<string> names, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<User> AddAsync(User userToAdd, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task UpdateAsync(User userToUpdate, CancellationToken cancellationToken = default) => Task.CompletedTask;

    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingAuditLogger : IAuditLogger {
        public string Action { get; private set; } = string.Empty;
        public UserId ActorId { get; private set; } = UserId.Empty;
        public string? TargetId { get; private set; }
        public string? Details { get; private set; }

        public void Log(string action, UserId actorId, string? targetType = null, string? targetId = null, string? details = null) {
            Action = action;
            ActorId = actorId;
            TargetId = targetId;
            Details = details;
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingNotificationTextRenderer : INotificationTextRenderer {
        public List<string> RenderedTypes { get; } = [];

        public NotificationText Render(string type, string? locale = null, params object[] arguments) =>
            new(type, Body: null);

        public NotificationText RenderFromPayload(string type, string payloadJson, string? locale = null) {
            RenderedTypes.Add(type);
            return new NotificationText(type, payloadJson);
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedDateTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow);
    }
}
