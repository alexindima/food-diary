using System.ComponentModel.DataAnnotations;
using FoodDiary.Mediator;
using FoodDiary.Modules.Notifications.Presentation.Mappings;
using FoodDiary.Modules.Notifications.Presentation.Responses;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Notifications.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/notifications")]
[Tags("Notifications")]
public sealed class NotificationOverviewController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet("overview")]
    [ProducesResponseType<NotificationOverviewHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetNotificationOverview(
        [FromCurrentUser] Guid userId,
        [FromQuery, MaxLength(128)] string? cursor = null,
        [FromQuery, Range(1, 50)] int limit = 50,
        [FromQuery] bool unreadOnly = false,
        [FromQuery] string? category = null) =>
        HandleOk(userId.ToNotificationOverviewQuery(cursor, limit, unreadOnly, category), static value => value.ToHttpResponse());

    [HttpGet("tasks/{taskId:guid}/unread")]
    [ProducesResponseType<List<Guid>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetUnreadTaskNotifications(Guid taskId, [FromCurrentUser] Guid userId) =>
        HandleOk(userId.ToUnreadTaskNotificationsQuery(taskId), static ids => ids.ToList());
}
