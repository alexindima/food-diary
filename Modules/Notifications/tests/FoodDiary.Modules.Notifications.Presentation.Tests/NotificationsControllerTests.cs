using FoodDiary.Presentation.Api.Tests;
using FoodDiary.Results;
using FoodDiary.Modules.Notifications.Application.Commands.MarkAllNotificationsRead;
using FoodDiary.Modules.Notifications.Application.Commands.MarkNotificationRead;
using FoodDiary.Modules.Notifications.Application.Commands.ScheduleTestNotification;
using FoodDiary.Modules.Notifications.Application.Commands.UpdateNotificationPreferences;
using FoodDiary.Modules.Notifications.Application.Models;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotificationPreferences;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotifications;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotificationOverview;
using FoodDiary.Modules.Notifications.Application.Queries.GetUnreadCount;
using FoodDiary.Modules.Notifications.Application.Queries.GetNotificationReadStatus;
using FoodDiary.Mediator;
using FoodDiary.Modules.Notifications.Presentation.Controllers;
using FoodDiary.Modules.Notifications.Presentation.Requests;
using FoodDiary.Modules.Notifications.Presentation.Contracts.Responses;
using FoodDiary.Modules.Notifications.Presentation.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Notifications.Presentation.Tests;

[ExcludeFromCodeCoverage]
public sealed class NotificationsControllerTests {
    [Fact]
    public void OriginalNotificationContracts_DoNotRequireInboxMetadata() {
        var item = new NotificationHttpResponse(Guid.NewGuid(), "legacy", "Title", Body: null, TargetUrl: null,
            ReferenceId: null, IsRead: false, CreatedAtUtc: DateTime.UtcNow);
        var overview = new NotificationOverviewHttpResponse([item], 1);
        var count = new UnreadCountHttpResponse(1);

        Assert.Equal("other", Assert.Single(overview.Items).Category);
        Assert.Empty(overview.UnreadByCategory);
        Assert.Null(overview.NextCursor);
        Assert.Empty(overview.Version);
        Assert.Empty(overview.Snapshot);
        Assert.Empty(count.Version);
    }

    [Fact]
    public async Task GetReadStatus_UsesCurrentUserAndReturnsOnlyConfirmedReadIdsAsync() {
        Guid[] ids = [Guid.NewGuid(), Guid.NewGuid()];
        IRequest<Result<IReadOnlyList<Guid>>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<IReadOnlyList<Guid>>([ids[0]]), request => sentRequest = request);
        NotificationsController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.GetReadStatus(new NotificationReadStatusHttpRequest(ids), userId);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        NotificationReadStatusHttpResponse response = Assert.IsType<NotificationReadStatusHttpResponse>(ok.Value);
        Assert.Equal(ids[0], Assert.Single(response.ReadIds));
        GetNotificationReadStatusQuery query = Assert.IsType<GetNotificationReadStatusQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
        Assert.Equal(ids, query.NotificationIds);
    }

    [Fact]
    public async Task GetNotificationOverview_ReturnsTheOrderedFeedAndTotalForTheCurrentUserAsync() {
        var item = new NotificationModel(Guid.NewGuid(), "info", "First", Body: null, TargetUrl: null, ReferenceId: null,
            IsRead: false, CreatedAtUtc: DateTime.UtcNow);
        NotificationModel older = item with { Id = Guid.NewGuid(), Title = "Second", IsRead = true };
        var overview = new NotificationOverviewModel([item, older], 7, new Dictionary<string, int>(StringComparer.Ordinal) { ["other"] = 7 }, "next", "v1", "s1");
        IRequest<Result<NotificationOverviewModel>>? sent = null;
        ISender sender = SubstituteSender.Create(Result.Success(overview), request => sent = request);
        var userId = Guid.NewGuid();

        var controller = new NotificationOverviewController(sender) {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() },
        };
        IActionResult result = await controller.GetNotificationOverview(userId, "cursor", 15, unreadOnly: true, category: "other");

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        NotificationOverviewHttpResponse response = Assert.IsType<NotificationOverviewHttpResponse>(ok.Value);
        GetNotificationOverviewQuery query = Assert.IsType<GetNotificationOverviewQuery>(sent);
        Assert.Multiple(
            () => Assert.Equal(userId, query.UserId),
            () => Assert.Equal("cursor", query.Cursor),
            () => Assert.Equal(15, query.PageSize),
            () => Assert.True(query.UnreadOnly),
            () => Assert.Equal("other", query.Category),
            () => Assert.Equal("other", response.Items[0].Category),
            () => Assert.Equal(7, response.UnreadByCategory["other"]),
            () => Assert.Equal("next", response.NextCursor),
            () => Assert.Equal("v1", response.Version),
            () => Assert.Equal("s1", response.Snapshot),
            () => Assert.Equal(new[] { item.Id, older.Id }, response.Items.Select(row => row.Id)),
            () => Assert.Equal(overview.UnreadCount, response.UnreadCount));
    }

    [Fact]
    public async Task GetNotifications_SendsQueryAndReturnsNotifications() {
        var notification = new NotificationModel(
            Guid.NewGuid(),
            "info",
            "Title",
            "Body",
            "/target",
            "ref-1",
            IsRead: false,
            DateTime.UtcNow);
        IRequest<Result<IReadOnlyList<NotificationModel>>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success<IReadOnlyList<NotificationModel>>([notification]), request => sentRequest = request);
        NotificationsController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.GetNotifications(userId);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        List<NotificationHttpResponse> response = Assert.IsType<List<NotificationHttpResponse>>(ok.Value);
        Assert.Single(response);
        Assert.Equal(notification.Id, response[0].Id);
        GetNotificationsQuery query = Assert.IsType<GetNotificationsQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task GetUnreadCount_SendsQueryAndReturnsCountResponse(bool badgeOnly) {
        IRequest<Result<NotificationCountModel>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(new NotificationCountModel(7, "v2")), request => sentRequest = request);
        NotificationsController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.GetUnreadCount(userId, badgeOnly);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        UnreadCountHttpResponse response = Assert.IsType<UnreadCountHttpResponse>(ok.Value);
        Assert.Equal(7, response.Count);
        Assert.Equal("v2", response.Version);
        GetUnreadCountQuery query = Assert.IsType<GetUnreadCountQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
        Assert.Equal(badgeOnly, query.BadgeOnly);
    }

    [Fact]
    public async Task ScheduleTestNotification_SendsCommandAndReturnsAcceptedResponse() {
        DateTime scheduledAtUtc = DateTime.UtcNow.AddSeconds(45);
        var model = new ScheduledNotificationModel("fasting.completed", 45, scheduledAtUtc);
        IRequest<Result<ScheduledNotificationModel>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(model), request => sentRequest = request);
        NotificationsController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var request = new ScheduleTestNotificationHttpRequest(45, "fasting.completed");

        IActionResult result = await controller.ScheduleTestNotification(userId, request);

        AcceptedResult accepted = Assert.IsType<AcceptedResult>(result);
        ScheduledNotificationHttpResponse response = Assert.IsType<ScheduledNotificationHttpResponse>(accepted.Value);
        Assert.Equal("fasting.completed", response.Type);
        Assert.Equal(45, response.DelaySeconds);
        Assert.Equal(scheduledAtUtc, response.ScheduledAtUtc);
        ScheduleTestNotificationCommand command = Assert.IsType<ScheduleTestNotificationCommand>(sentRequest);
        Assert.Equal(userId, command.UserId);
        Assert.Equal(45, command.DelaySeconds);
        Assert.Equal("fasting.completed", command.Type);
    }

    [Fact]
    public async Task MarkAsRead_SendsCommandAndReturnsNoContent() {
        IRequest<Result>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(), request => sentRequest = request);
        NotificationsController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var notificationId = Guid.NewGuid();

        IActionResult result = await controller.MarkAsRead(notificationId, userId);

        Assert.IsType<NoContentResult>(result);
        MarkNotificationReadCommand command = Assert.IsType<MarkNotificationReadCommand>(sentRequest);
        Assert.Equal(userId, command.UserId);
        Assert.Equal(notificationId, command.NotificationId);
    }

    [Fact]
    public async Task MarkAllAsRead_SendsCommandAndReturnsNoContent() {
        IRequest<Result>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(), request => sentRequest = request);
        NotificationsController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.MarkAllAsRead(userId);

        Assert.IsType<NoContentResult>(result);
        MarkAllNotificationsReadCommand command = Assert.IsType<MarkAllNotificationsReadCommand>(sentRequest);
        Assert.Equal(userId, command.UserId);
    }

    [Fact]
    public async Task GetNotificationPreferences_SendsQueryAndReturnsPreferences() {
        var model = new NotificationPreferencesModel(
            PushNotificationsEnabled: true,
            FastingPushNotificationsEnabled: false,
            SocialPushNotificationsEnabled: true,
            FastingCheckInReminderHours: 12,
            FastingCheckInFollowUpReminderHours: 20);
        IRequest<Result<NotificationPreferencesModel>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(model), request => sentRequest = request);
        NotificationsController controller = CreateController(sender);
        var userId = Guid.NewGuid();

        IActionResult result = await controller.GetNotificationPreferences(userId);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        NotificationPreferencesHttpResponse response = Assert.IsType<NotificationPreferencesHttpResponse>(ok.Value);
        Assert.True(response.PushNotificationsEnabled);
        GetNotificationPreferencesQuery query = Assert.IsType<GetNotificationPreferencesQuery>(sentRequest);
        Assert.Equal(userId, query.UserId);
    }

    [Fact]
    public async Task UpdateNotificationPreferences_SendsCommandAndReturnsPreferences() {
        var model = new NotificationPreferencesModel(
            PushNotificationsEnabled: false,
            FastingPushNotificationsEnabled: true,
            SocialPushNotificationsEnabled: false,
            FastingCheckInReminderHours: 10,
            FastingCheckInFollowUpReminderHours: 18);
        IRequest<Result<NotificationPreferencesModel>>? sentRequest = null;
        ISender sender = SubstituteSender.Create(Result.Success(model), request => sentRequest = request);
        NotificationsController controller = CreateController(sender);
        var userId = Guid.NewGuid();
        var request = new UpdateNotificationPreferencesHttpRequest(
            PushNotificationsEnabled: false,
            FastingPushNotificationsEnabled: true,
            SocialPushNotificationsEnabled: false,
            FastingCheckInReminderHours: 10,
            FastingCheckInFollowUpReminderHours: 18);

        IActionResult result = await controller.UpdateNotificationPreferences(userId, request);

        OkObjectResult ok = Assert.IsType<OkObjectResult>(result);
        NotificationPreferencesHttpResponse response = Assert.IsType<NotificationPreferencesHttpResponse>(ok.Value);
        Assert.True(response.FastingPushNotificationsEnabled);
        UpdateNotificationPreferencesCommand command = Assert.IsType<UpdateNotificationPreferencesCommand>(sentRequest);
        Assert.Equal(userId, command.UserId);
        Assert.Equal(10, command.FastingCheckInReminderHours);
    }

    private static NotificationsController CreateController(ISender sender) =>
        new(sender) {
            ControllerContext = new ControllerContext {
                HttpContext = new DefaultHttpContext(),
            },
        };
}
