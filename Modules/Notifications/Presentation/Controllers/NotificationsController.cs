using FoodDiary.Modules.Notifications.Presentation.Mappings;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;

using FoodDiary.Modules.Notifications.Presentation.Requests;
using FoodDiary.Modules.Notifications.Presentation.Contracts.Responses;
using FoodDiary.Modules.Notifications.Presentation.Responses;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace FoodDiary.Modules.Notifications.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/notifications")]
public sealed class NotificationsController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<List<NotificationHttpResponse>>(StatusCodes.Status200OK)]
    public Task<IActionResult> GetNotifications([FromCurrentUser] Guid userId) =>
        HandleOk(userId.ToNotificationsQuery(), static value => value.Select(x => x.ToHttpResponse()).ToList());

    [HttpGet("unread-count")]
    [ProducesResponseType<UnreadCountHttpResponse>(StatusCodes.Status200OK)]
    public Task<IActionResult> GetUnreadCount([FromCurrentUser] Guid userId, [FromQuery] bool badgeOnly = false) =>
        HandleOk(userId.ToUnreadCountQuery(badgeOnly), static value => new UnreadCountHttpResponse(value.Count, value.Version));

    [HttpPost("read-status")]
    [ProducesResponseType<NotificationReadStatusHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetReadStatus([FromBody] NotificationReadStatusHttpRequest request, [FromCurrentUser] Guid userId) =>
        HandleOk(request.ToQuery(userId), static value => new NotificationReadStatusHttpResponse(value));

    [HttpPut("{notificationId:guid}/read")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> MarkAsRead(Guid notificationId, [FromCurrentUser] Guid userId) =>
        HandleNoContent(notificationId.ToMarkReadCommand(userId));

    [HttpPut("read-all")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> MarkAllAsRead(
        [FromCurrentUser] Guid userId,
        [FromQuery] string? snapshot = null,
        [FromQuery] string? category = null) =>
        HandleNoContent(userId.ToMarkAllReadCommand(snapshot, category));

    [HttpPost("test/schedule")]
    [ProducesResponseType<ScheduledNotificationHttpResponse>(StatusCodes.Status202Accepted)]
    [EnableIdempotency]
    [EnableRateLimiting(PresentationPolicyNames.TestDeliveryRateLimitPolicyName)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    public Task<IActionResult> ScheduleTestNotification(
        [FromCurrentUser] Guid userId,
        [FromBody] ScheduleTestNotificationHttpRequest request) =>
        HandleAccepted(request.ToCommand(userId), static value => value.ToHttpResponse());

    [HttpGet("preferences")]
    [ProducesResponseType<NotificationPreferencesHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetNotificationPreferences([FromCurrentUser] Guid userId) =>
        HandleOk(userId.ToNotificationPreferencesQuery(), static value => value.ToHttpResponse());

    [HttpPut("preferences")]
    [ProducesResponseType<NotificationPreferencesHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> UpdateNotificationPreferences(
        [FromCurrentUser] Guid userId,
        [FromBody] UpdateNotificationPreferencesHttpRequest request) =>
        HandleOk(request.ToCommand(userId), static value => value.ToHttpResponse());
}
