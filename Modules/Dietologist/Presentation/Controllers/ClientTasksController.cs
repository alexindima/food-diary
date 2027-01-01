using FoodDiary.Mediator;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Modules.Dietologist.Presentation.Mappings;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Responses;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace FoodDiary.Modules.Dietologist.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/client-tasks")]
public sealed class ClientTasksController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<List<ClientTaskHttpResponse>>(StatusCodes.Status200OK)]
    public Task<IActionResult> GetMyTasks(
        [FromCurrentUser] Guid userId,
        [FromQuery] GetMyClientTasksHttpQuery? query = null) =>
        HandleOk(userId.ToMyClientTasksQuery(query), static value => value.Select(task => task.ToHttpResponse()).ToList());

    [HttpGet("plan")]
    [ProducesResponseType<ClientTaskPlanHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetMyTaskPlan(
        [FromCurrentUser] Guid userId,
        [FromQuery, BindRequired] DateTimeOffset fromUtc,
        [FromQuery, BindRequired] DateTimeOffset toUtc,
        [FromQuery, OpenApiNumericRange(PresentationQueryLimits.MinimumPageSize, PresentationQueryLimits.MaximumPageSize)] int limit = 12) =>
        HandleOk(userId.ToMyClientTaskPlanQuery(fromUtc, toUtc, limit), static value => value.ToHttpResponse());

    [HttpPut("{taskId:guid}/status")]
    [ProducesResponseType<ClientTaskHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> ChangeStatus(
        Guid taskId,
        [FromCurrentUser] Guid userId,
        [FromBody] ChangeClientTaskStatusHttpRequest request) =>
        HandleOk(request.ToCommand(userId, taskId), static value => value.ToHttpResponse());
}
