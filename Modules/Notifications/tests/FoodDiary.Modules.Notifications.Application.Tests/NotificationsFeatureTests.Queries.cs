using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotificationOverview;
using FoodDiary.Modules.Notifications.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Application.Abstractions.Models;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotifications;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Notifications.Application.Queries.GetUnreadCount;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.Notifications.Application.Models;

namespace FoodDiary.Modules.Notifications.Application.Tests;

public partial class NotificationsFeatureTests {
    [ExcludeFromCodeCoverage]
    private sealed class OverviewSnapshot : IReadSnapshotExecutor {
        public Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
            CancellationToken cancellationToken = default) => operation(cancellationToken);
    }

    [Fact]
    public async Task GetNotificationOverview_RejectsAnotherOwnerBeforeReadingTheFeed() {
        INotificationUserContextService contexts = Substitute.For<INotificationUserContextService>();
        contexts.GetAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(new NotificationUserContext(UserId.New(), HasPassword: true, Language: "en")));
        INotificationInboxReader repository = Substitute.For<INotificationInboxReader>();
        var handler = new GetNotificationOverviewQueryHandler(
            contexts, repository, new RecordingNotificationTextRenderer(), new OverviewSnapshot());

        Result<NotificationOverviewModel> result = await handler.Handle(
            new GetNotificationOverviewQuery(Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
        Assert.Empty(repository.ReceivedCalls());
    }

    [Theory]
    [InlineData("not.a-guid", 20, null)]
    [InlineData("9223372036854775807.67dd74b24daa48fdaab1055999dd3000", 20, null)]
    [InlineData(null, 51, null)]
    [InlineData(null, 0, null)]
    [InlineData(null, 20, "unsupported")]
    public async Task GetNotificationOverview_RejectsInvalidPageBeforeReadingAsync(string? cursor, int size, string? category) {
        INotificationInboxReader repository = Substitute.For<INotificationInboxReader>();
        var handler = new GetNotificationOverviewQueryHandler(
            CreateNotificationUserContextService(CreateUser()), repository, new RecordingNotificationTextRenderer(), new OverviewSnapshot());

        Result<NotificationOverviewModel> result = await handler.Handle(
            new GetNotificationOverviewQuery(Guid.NewGuid(), cursor, size, Category: category), CancellationToken.None);

        ResultAssert.Failure(result, "Notifications.InvalidFeedRequest");
        Assert.Empty(repository.ReceivedCalls());
    }

    [Fact]
    public async Task GetNotificationOverview_ScopesPagingButKeepsCountsForEverySectionAsync() {
        User user = CreateUser();
        var repository = new InMemoryNotificationRepository();
        foreach (string type in new[] {
            NotificationTypes.NewClientTask, NotificationTypes.NewComment, NotificationTypes.WeeklyCheckIn,
            NotificationTypes.NewRecommendation, NotificationTypes.MealReminder, NotificationTypes.Achievement,
        }) {
            repository.Seed(Notification.Create(user.Id, type, "{}"));
        }
        var handler = new GetNotificationOverviewQueryHandler(
            CreateNotificationUserContextService(user), repository, new RecordingNotificationTextRenderer(), new OverviewSnapshot());
        var request = new GetNotificationOverviewQuery(user.Id.Value, PageSize: 1, UnreadOnly: true, Category: "dietitian");
        NotificationOverviewModel first = (await handler.Handle(request, CancellationToken.None)).Value;
        Assert.NotNull(first.NextCursor);

        NotificationOverviewModel last = (await handler.Handle(request with { Cursor = first.NextCursor }, CancellationToken.None)).Value;

        Assert.Null(last.NextCursor);
        Assert.Equal("dietitian.2.0", first.Snapshot);
        Assert.Equal(first.Snapshot, last.Snapshot);
        Assert.Equal(6, last.UnreadCount);
        Assert.Equal(2, first.UnreadByCategory["dietitian"]);
        foreach (string section in new[] { "weekly", "recipes", "diary", "other" }) {
            Assert.Equal(1, first.UnreadByCategory[section]);
        }
        Assert.Equal(new[] { NotificationTypes.NewClientTask, NotificationTypes.NewRecommendation },
            new[] { Assert.Single(first.Items).Type, Assert.Single(last.Items).Type }.Order(StringComparer.Ordinal), StringComparer.Ordinal);
    }

    [Theory]
    [InlineData(2)]
    [InlineData(50)]
    [InlineData(53)]
    public async Task GetNotificationOverview_OnlyCountsVisibleUnreadItemsIncludingThoseBeyondThePage(int visible) {
        User user = CreateUser();
        var repository = new InMemoryNotificationRepository();
        repository.Seed(Notification.Create(UserId.New(), NotificationTypes.FastingCompleted, "{}"));
        repository.Seed(Notification.Create(user.Id, NotificationTypes.PasswordSetupSuggested, "{}"));
        var read = Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}");
        read.MarkAsRead();
        repository.Seed(read);
        for (int i = 1; i < visible; i++) {
            repository.Seed(Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}"));
        }
        var renderer = new RecordingNotificationTextRenderer();
        var handler = new GetNotificationOverviewQueryHandler(
            CreateNotificationUserContextService(user), repository, renderer, new OverviewSnapshot());

        Result<NotificationOverviewModel> result = await handler.Handle(
            new GetNotificationOverviewQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Multiple(
            () => Assert.Equal(visible - 1, result.Value.UnreadCount),
            () => Assert.Equal(Math.Min(visible, 50), result.Value.Items.Count),
            () => Assert.Equal(result.Value.Items.Count, renderer.RenderedTypes.Count),
            () => Assert.All(result.Value.Items, item => Assert.Equal(NotificationTypes.FastingCompleted, item.Type)));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task GetUnreadCount_WhenContextHasDifferentOwner_DoesNotReadFeed(bool badgeOnly) {
        INotificationUserContextService contexts = Substitute.For<INotificationUserContextService>();
        contexts.GetAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(new NotificationUserContext(UserId.New(), HasPassword: false, Language: "en")));
        INotificationInboxReader repository = Substitute.For<INotificationInboxReader>();
        var handler = new GetUnreadCountQueryHandler(repository, contexts);

        Result<NotificationCountModel> result = await handler.Handle(new GetUnreadCountQuery(Guid.NewGuid(), badgeOnly), CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
        Assert.Empty(repository.ReceivedCalls());
    }

    [Fact]
    public async Task GetUnreadCount_BadgeSkipsHistoryAndRespectsVisibilityAsync() {
        User user = CreateUser();
        INotificationInboxReader repository = Substitute.For<INotificationInboxReader>();
        repository.GetUnreadBadgeAsync(user.Id, NotificationTypes.PasswordSetupSuggested, CancellationToken.None)
            .Returns(new NotificationBadgeSummary(2, -57));
        var handler = new GetUnreadCountQueryHandler(repository, CreateNotificationUserContextService(user));

        Result<NotificationCountModel> result = await handler.Handle(
            new GetUnreadCountQuery(user.Id.Value, BadgeOnly: true), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(new NotificationCountModel(2, "badge.2.-57"), result.Value);
        Assert.Single(repository.ReceivedCalls());
    }

    [Fact]
    public async Task GetUnreadCount_ReturnsCount() {
        var userId = UserId.New();
        var repo = new InMemoryNotificationRepository();
        repo.Seed(Notification.Create(userId, "info", "{}"));
        repo.Seed(Notification.Create(userId, "info", "{}"));

        var handler = new GetUnreadCountQueryHandler(
            repo,
            CreateNotificationUserContextService(CreateUser(userId)));
        Result<NotificationCountModel> result = await handler.Handle(
            new GetUnreadCountQuery(userId.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(2, result.Value.Count);
    }

    [Fact]
    public async Task GetUnreadCount_WithNullUserId_ReturnsInvalidToken() {
        var handler = new GetUnreadCountQueryHandler(
            new InMemoryNotificationRepository(),
            CreateNotificationUserContextService(CreateUser()));

        Result<NotificationCountModel> result = await handler.Handle(new GetUnreadCountQuery(UserId: null), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetUnreadCount_WithPasswordUser_ExcludesPasswordSetupSuggestion() {
        var userId = UserId.New();
        User user = CreateUser(userId);
        var repo = new InMemoryNotificationRepository();
        repo.Seed(Notification.Create(userId, NotificationTypes.PasswordSetupSuggested, "{}"));
        repo.Seed(Notification.Create(userId, NotificationTypes.FastingCompleted, "{}"));
        var handler = new GetUnreadCountQueryHandler(
            repo,
            CreateNotificationUserContextService(user));

        Result<NotificationCountModel> result = await handler.Handle(
            new GetUnreadCountQuery(userId.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(1, result.Value.Count);
    }

    [Fact]
    public async Task GetUnreadCount_WhenUserDeleted_ReturnsFailure() {
        var userId = UserId.New();
        var repo = new InMemoryNotificationRepository();
        repo.Seed(Notification.Create(userId, "info", "{}"));
        var handler = new GetUnreadCountQueryHandler(
            repo,
            CreateNotificationUserContextService(CreateDeletedUser(userId)));

        Result<NotificationCountModel> result = await handler.Handle(
            new GetUnreadCountQuery(userId.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task NotificationUserContextService_WhenUserMissing_ReturnsAccessFailure() {
        IUserNotificationProfileReadService userProfileService = Substitute.For<IUserNotificationProfileReadService>();
        userProfileService
            .GetAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<UserNotificationProfileModel>(AuthenticationErrors.InvalidToken)));
        var service = new NotificationUserContextService(userProfileService);

        Result<NotificationUserContext> result = await service.GetAsync(UserId.New(), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetNotifications_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new GetNotificationsQueryHandler(
            CreateNotificationUserContextService(CreateUser()),
            new InMemoryNotificationRepository(), new RecordingNotificationTextRenderer());

        Result<IReadOnlyList<NotificationModel>> result = await handler.Handle(new GetNotificationsQuery(Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetNotifications_WhenUserDeleted_ReturnsAccessFailure() {
        var userId = UserId.New();
        var handler = new GetNotificationsQueryHandler(
            CreateNotificationUserContextService(CreateDeletedUser(userId)),
            new InMemoryNotificationRepository(), new RecordingNotificationTextRenderer());

        Result<IReadOnlyList<NotificationModel>> result = await handler.Handle(new GetNotificationsQuery(userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
    }

    [Fact]
    public async Task GetNotifications_WhenAccessibleContextFails_ReturnsFailure() {
        var userId = UserId.New();
        INotificationUserContextService contextService = Substitute.For<INotificationUserContextService>();
        contextService
            .GetAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<NotificationUserContext>(AuthenticationErrors.InvalidToken)));
        var handler = new GetNotificationsQueryHandler(
            contextService,
            new InMemoryNotificationRepository(), new RecordingNotificationTextRenderer());

        Result<IReadOnlyList<NotificationModel>> result = await handler.Handle(new GetNotificationsQuery(userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetNotifications_WithPasswordUser_HidesPasswordSetupSuggestion() {
        var user = User.Create("password-notifications@example.com", "hash");
        var repo = new InMemoryNotificationRepository();
        repo.Seed(Notification.Create(user.Id, NotificationTypes.PasswordSetupSuggested, "{}"));
        repo.Seed(Notification.Create(user.Id, NotificationTypes.FastingCompleted, "{}"));
        var renderer = new RecordingNotificationTextRenderer();
        var handler = new GetNotificationsQueryHandler(
            CreateNotificationUserContextService(user),
            repo, renderer);

        Result<IReadOnlyList<NotificationModel>> result = await handler.Handle(new GetNotificationsQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Single(result.Value);
        Assert.Equal(NotificationTypes.FastingCompleted, result.Value[0].Type);
        Assert.Equal([NotificationTypes.FastingCompleted], renderer.RenderedTypes);
    }

    [Fact]
    public async Task GetUnreadCount_WhenAccessibleContextFails_ReturnsFailure() {
        var userId = UserId.New();
        INotificationUserContextService contextService = Substitute.For<INotificationUserContextService>();
        contextService
            .GetAsync(Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<NotificationUserContext>(AuthenticationErrors.InvalidToken)));
        var handler = new GetUnreadCountQueryHandler(
            new InMemoryNotificationRepository(),
            contextService);

        Result<NotificationCountModel> result = await handler.Handle(new GetUnreadCountQuery(userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }
}
