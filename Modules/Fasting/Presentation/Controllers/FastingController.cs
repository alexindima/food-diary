using System.ComponentModel.DataAnnotations;
using FoodDiary.Modules.Fasting.Presentation.Mappings.Mappings;
using FoodDiary.Modules.Fasting.Presentation.Mappings;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Modules.Fasting.Presentation.Requests;
using FoodDiary.Modules.Fasting.Presentation.Contracts.Responses;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace FoodDiary.Modules.Fasting.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/fasting")]
public sealed class FastingController(ISender mediator) : AuthorizedController(mediator) {
    [HttpPost("start")]
    [EnableIdempotency(requireKey: true, ReplayCommitted = true)]
    [ProducesResponseType<FastingSessionHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Start([FromCurrentUser] Guid userId, [FromBody] StartFastingHttpRequest request) =>
        HandleOk(
            request.ToCommand(userId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => value.ToHttpResponse());

    [HttpPut("end")]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<FastingSessionHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> End(
        [FromCurrentUser] Guid userId,
        [FromQuery, BindRequired] Guid expectedSessionId,
        [FromQuery, BindRequired, Range(0, int.MaxValue)] int expectedDurationRevision) =>
        HandleOk(userId.ToEndCommand(expectedSessionId, expectedDurationRevision), static value => value.ToHttpResponse());

    [HttpPut("current/duration")]
    [ProducesResponseType<FastingSessionHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> ExtendDuration(
        [FromCurrentUser] Guid userId,
        [FromBody] ExtendActiveFastingHttpRequest request,
        [FromQuery, BindRequired] Guid expectedSessionId,
        [FromQuery, BindRequired, Range(0, int.MaxValue)] int expectedDurationRevision) =>
        HandleOk(request.ToExtendCommand(userId, expectedSessionId, expectedDurationRevision), static value => value.ToHttpResponse());

    [HttpPut("current/duration/reduce")]
    [ProducesResponseType<FastingSessionHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> ReduceDuration(
        [FromCurrentUser] Guid userId,
        [FromBody] ReduceActiveFastingTargetHttpRequest request,
        [FromQuery, BindRequired] Guid expectedSessionId,
        [FromQuery, BindRequired, Range(0, int.MaxValue)] int expectedDurationRevision) =>
        HandleOk(request.ToReduceCommand(userId, expectedSessionId, expectedDurationRevision), static value => value.ToHttpResponse());

    [HttpPut("current/check-in")]
    [ProducesResponseType<FastingSessionHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> UpdateCheckIn(
        [FromCurrentUser] Guid userId,
        [FromBody] UpdateFastingCheckInHttpRequest request,
        [FromQuery, BindRequired] Guid expectedSessionId,
        [FromQuery, BindRequired, Range(0, int.MaxValue)] int expectedCheckInCount) =>
        HandleOk(request.ToCheckInCommand(userId, expectedSessionId, expectedCheckInCount), static value => value.ToHttpResponse());

    [HttpPut("current/skip-day")]
    [ProducesResponseType<FastingSessionHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> SkipCyclicDay(
        [FromCurrentUser] Guid userId,
        [FromQuery, BindRequired] Guid expectedSessionId) =>
        HandleOk(userId.ToSkipCyclicDayCommand(expectedSessionId), static value => value.ToHttpResponse());

    [HttpPut("current/postpone-day")]
    [ProducesResponseType<FastingSessionHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> PostponeCyclicDay(
        [FromCurrentUser] Guid userId,
        [FromQuery, BindRequired] Guid expectedSessionId) =>
        HandleOk(userId.ToPostponeCyclicDayCommand(expectedSessionId), static value => value.ToHttpResponse());

}
