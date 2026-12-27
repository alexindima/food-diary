using FoodDiary.Mediator;
using FoodDiary.Modules.Notifications.Presentation.Mappings;
using FoodDiary.Modules.Notifications.Presentation.Responses;
using FoodDiary.Presentation.Api.Controllers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Notifications.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/notifications/overview")]
[Tags("Notifications")]
public sealed class NotificationOverviewController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<NotificationOverviewHttpResponse>(StatusCodes.Status200OK)]
    public Task<IActionResult> GetNotificationOverview([FromCurrentUser] Guid userId) =>
        HandleOk(userId.ToNotificationOverviewQuery(), static value => value.ToHttpResponse());
}
