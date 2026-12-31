using FoodDiary.Mediator;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Modules.Dietologist.Presentation.Mappings;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Responses;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Requests;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Dietologist.Presentation.Controllers;

[ApiController]
[Authorize(Roles = PresentationRoleNames.Dietologist)]
[Route("api/v{version:apiVersion}/dietologist/clients")]
public sealed class DietologistClientTasksController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet("{clientUserId:guid}/tasks")]
    [ProducesResponseType<List<ClientTaskHttpResponse>>(StatusCodes.Status200OK)]
    public Task<IActionResult> GetTasksForClient(
        Guid clientUserId,
        [FromCurrentUser] Guid userId,
        [FromQuery] OffsetPaginationHttpQuery? query = null,
        [FromQuery] Guid? recommendationId = null) =>
        HandleOk(clientUserId.ToClientTasksQuery(userId, query?.Page ?? 1, query?.Limit ?? 50, recommendationId),
            static value => value.Select(task => task.ToHttpResponse()).ToList());

    [HttpPost("{clientUserId:guid}/tasks")]
    [EnableIdempotency(ReplayCommitted = true)]
    [ProducesResponseType<ClientTaskHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> CreateTask(
        Guid clientUserId,
        [FromCurrentUser] Guid userId,
        [FromBody] CreateClientTaskHttpRequest request) =>
        HandleCreated(
            request.ToCommand(userId, clientUserId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => value.ToHttpResponse());

    [HttpPut("tasks/{taskId:guid}/cancel")]
    [ProducesResponseType<ClientTaskHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> CancelTask(
        Guid taskId,
        [FromCurrentUser] Guid userId,
        [FromBody] CancelClientTaskHttpRequest? request = null) =>
        HandleOk(taskId.ToCancelClientTaskCommand(userId, request?.ExpectedStatusChangedAtUtc), static value => value.ToHttpResponse());
}
