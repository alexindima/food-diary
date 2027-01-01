using FoodDiary.Modules.Notifications.Application.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Notifications.Application.Commands.MarkAllNotificationsRead;
using FoodDiary.Modules.Notifications.Application.Commands.MarkNotificationRead;
using FoodDiary.Modules.Notifications.Application.Services;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Notifications.Application.Tests;

public partial class NotificationsFeatureTests {

    [Fact]
    public async Task Refresh_WithPassword_OnlyPushesVisibleUnreadCount() {
        var userId = UserId.New();
        var repo = new InMemoryNotificationRepository();
        repo.Seed(Notification.Create(userId, NotificationTypes.PasswordSetupSuggested, "{}"));
        repo.Seed(Notification.Create(userId, "info", "{}"));
        var pusher = new RecordingNotificationPusher();
        var service = new NotificationClientRefreshService(repo, pusher, CreateNotificationUserContextService(CreateUser(userId)));

        await service.RefreshAsync(userId, pushChanged: true, CancellationToken.None);

        Assert.Equal(1, pusher.UnreadCount);
        Assert.Equal(userId.Value, pusher.NotificationsChangedUserId);
    }

    [Fact]
    public async Task Refresh_WithUnavailableProfile_DoesNotPushAnUnfilteredCount() {
        var userId = UserId.New();
        INotificationUserContextService context = Substitute.For<INotificationUserContextService>();
        context.GetAsync(userId, Arg.Any<CancellationToken>())
            .Returns(Result.Failure<NotificationUserContext>(AuthenticationErrors.InvalidToken));
        var pusher = new RecordingNotificationPusher();
        var service = new NotificationClientRefreshService(new InMemoryNotificationRepository(), pusher, context);

        await service.RefreshAsync(userId, pushChanged: true, CancellationToken.None);

        Assert.Null(pusher.UnreadCount);
        Assert.Null(pusher.NotificationsChangedUserId);
    }

    [Fact]
    public async Task MarkNotificationRead_WithValidOwnership_Succeeds() {
        var userId = UserId.New();
        var notification = Notification.Create(userId, "info", "{}");
        var repo = new InMemoryNotificationRepository();
        repo.Seed(notification);
        var pusher = new RecordingNotificationPusher();

        RecordingPostCommitActionQueue postCommitActionQueue = CreatePostCommitActionQueue();
        var handler = new MarkNotificationReadCommandHandler(repo, CreateCurrentUserAccessService(CreateUser(userId)), new NotificationClientRefreshService(repo, pusher, CreateNotificationUserContextService(CreateUser(userId))), postCommitActionQueue);
        Result result = await handler.Handle(
            new MarkNotificationReadCommand(userId.Value, notification.Id.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(notification.IsRead);
        Assert.Null(pusher.UnreadCountUserId);
        Assert.True(postCommitActionQueue.HasActions);

        await postCommitActionQueue.FlushAsync(CancellationToken.None);

        Assert.Equal(userId.Value, pusher.UnreadCountUserId);
        Assert.Equal(0, pusher.UnreadCount);
        Assert.Equal(userId.Value, pusher.NotificationsChangedUserId);
    }

    [Fact]
    public async Task MarkNotificationRead_WhenNotOwned_ReturnsFailure() {
        var ownerId = UserId.New();
        var otherUserId = UserId.New();
        var notification = Notification.Create(ownerId, "info", "{}");
        var repo = new InMemoryNotificationRepository();
        repo.Seed(notification);

        var handler = new MarkNotificationReadCommandHandler(repo, CreateCurrentUserAccessService(CreateUser(otherUserId)), new NotificationClientRefreshService(repo, new RecordingNotificationPusher(), CreateNotificationUserContextService(CreateUser(otherUserId))), CreatePostCommitActionQueue());
        Result result = await handler.Handle(
            new MarkNotificationReadCommand(otherUserId.Value, notification.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Dietologist.InvitationNotFound", result.Error.Code),
            () => Assert.Equal("Dietologist invitation was not found.", result.Error.Message),
            () => Assert.Equal(ErrorKind.NotFound, result.Error.Kind),
            () => Assert.Null(result.Error.Details));
    }

    [Fact]
    public async Task MarkNotificationRead_WhenNotFound_ReturnsFailure() {
        var repo = new InMemoryNotificationRepository();
        var userId = UserId.New();
        var handler = new MarkNotificationReadCommandHandler(repo, CreateCurrentUserAccessService(CreateUser(userId)), new NotificationClientRefreshService(repo, new RecordingNotificationPusher(), CreateNotificationUserContextService(CreateUser(userId))), CreatePostCommitActionQueue());

        Result result = await handler.Handle(
            new MarkNotificationReadCommand(userId.Value, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Multiple(
            () => Assert.Equal("Dietologist.InvitationNotFound", result.Error.Code),
            () => Assert.Equal("Dietologist invitation was not found.", result.Error.Message),
            () => Assert.Equal(ErrorKind.NotFound, result.Error.Kind),
            () => Assert.Null(result.Error.Details));
    }

    [Fact]
    public async Task MarkNotificationRead_WithNullUserId_ReturnsFailure() {
        var repo = new InMemoryNotificationRepository();
        var handler = new MarkNotificationReadCommandHandler(
            repo,
            CreateCurrentUserAccessService(CreateUser()),
            new NotificationClientRefreshService(repo, new RecordingNotificationPusher(), CreateNotificationUserContextService(CreateUser())),
            CreatePostCommitActionQueue());

        Result result = await handler.Handle(
            new MarkNotificationReadCommand(UserId: null, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task MarkNotificationRead_WithEmptyNotificationId_ReturnsValidationFailure() {
        var userId = UserId.New();
        var repo = new InMemoryNotificationRepository();
        var handler = new MarkNotificationReadCommandHandler(
            repo,
            CreateCurrentUserAccessService(CreateUser(userId)),
            new NotificationClientRefreshService(repo, new RecordingNotificationPusher(), CreateNotificationUserContextService(CreateUser(userId))),
            CreatePostCommitActionQueue());

        Result result = await handler.Handle(
            new MarkNotificationReadCommand(userId.Value, Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Contains("NotificationId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task MarkNotificationRead_WhenUserDeleted_ReturnsFailure() {
        var userId = UserId.New();
        var notification = Notification.Create(userId, "info", "{}");
        var repo = new InMemoryNotificationRepository();
        repo.Seed(notification);
        var handler = new MarkNotificationReadCommandHandler(repo, CreateCurrentUserAccessService(CreateDeletedUser(userId)), new NotificationClientRefreshService(repo, new RecordingNotificationPusher(), CreateNotificationUserContextService(CreateUser(userId))), CreatePostCommitActionQueue());

        Result result = await handler.Handle(
            new MarkNotificationReadCommand(userId.Value, notification.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.False(notification.IsRead);
    }

    [Fact]
    public async Task MarkAllNotificationsRead_WithValidUserId_Succeeds() {
        var userId = UserId.New();
        var repo = new InMemoryNotificationRepository();
        repo.Seed(Notification.Create(userId, "info", "{}"));
        repo.Seed(Notification.Create(userId, "info", "{}"));
        var pusher = new RecordingNotificationPusher();
        RecordingPostCommitActionQueue postCommitActionQueue = CreatePostCommitActionQueue();
        var handler = new MarkAllNotificationsReadCommandHandler(repo, CreateNotificationUserContextService(CreateUser(userId)), new NotificationClientRefreshService(repo, pusher, CreateNotificationUserContextService(CreateUser(userId))), postCommitActionQueue);

        Result result = await handler.Handle(
            new MarkAllNotificationsReadCommand(userId.Value),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(repo.MarkAllReadCalled);
        Assert.Null(pusher.UnreadCountUserId);
        Assert.True(postCommitActionQueue.HasActions);

        await postCommitActionQueue.FlushAsync(CancellationToken.None);

        Assert.Equal(userId.Value, pusher.UnreadCountUserId);
        Assert.Equal(0, pusher.UnreadCount);
        Assert.Equal(userId.Value, pusher.NotificationsChangedUserId);
    }

    [Fact]
    public async Task MarkAllNotificationsRead_WithNullUserId_ReturnsFailure() {
        var repo = new InMemoryNotificationRepository();
        var handler = new MarkAllNotificationsReadCommandHandler(
            repo,
            CreateNotificationUserContextService(CreateUser()),
            new NotificationClientRefreshService(repo, new RecordingNotificationPusher(), CreateNotificationUserContextService(CreateUser())),
            CreatePostCommitActionQueue());

        Result result = await handler.Handle(
            new MarkAllNotificationsReadCommand(UserId: null),
            CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task MarkAllNotificationsRead_WhenUserDeleted_ReturnsFailure() {
        var userId = UserId.New();
        var repo = new InMemoryNotificationRepository();
        var handler = new MarkAllNotificationsReadCommandHandler(repo, CreateNotificationUserContextService(CreateDeletedUser(userId)), new NotificationClientRefreshService(repo, new RecordingNotificationPusher(), CreateNotificationUserContextService(CreateUser(userId))), CreatePostCommitActionQueue());

        Result result = await handler.Handle(
            new MarkAllNotificationsReadCommand(userId.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.AccountDeleted", result.Error.Code);
        Assert.False(repo.MarkAllReadCalled);
    }

    [Theory]
    [InlineData(null, "recipes", "Notifications.InvalidFeedRequest")]
    [InlineData("1.0", "unknown", "Notifications.InvalidFeedRequest")]
    [InlineData("1.0", "recipes", "Notifications.FeedChanged")]
    public async Task MarkAllNotificationsRead_InvalidOrStaleScopeNeverWritesOrNotifiesAsync(
        string? snapshot, string category, string error) {
        var owner = UserId.New();
        var repository = new InMemoryNotificationRepository();
        repository.Seed(Notification.Create(owner, NotificationTypes.NewComment, "{}"));
        repository.Seed(Notification.Create(owner, NotificationTypes.NewComment, "{}"));
        RecordingPostCommitActionQueue actions = CreatePostCommitActionQueue();
        INotificationUserContextService contexts = CreateNotificationUserContextService(CreateUser(owner));
        var handler = new MarkAllNotificationsReadCommandHandler(repository, contexts,
            new NotificationClientRefreshService(repository, new RecordingNotificationPusher(), contexts), actions);

        Result result = await handler.Handle(new MarkAllNotificationsReadCommand(owner.Value, snapshot, category), CancellationToken.None);

        ResultAssert.Failure(result, error);
        Assert.False(repository.MarkAllReadCalled);
        Assert.False(actions.HasActions);
    }
}
