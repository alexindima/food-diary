using FoodDiary.Modules.Meals.Presentation.Mappings.Mappings;
using FoodDiary.Modules.Meals.Presentation.Mappings;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;

using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Contracts.Responses;
using FoodDiary.Modules.Meals.Presentation.Responses;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace FoodDiary.Modules.Meals.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/meals")]
public sealed class MealsController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet("overview")]
    [ProducesResponseType<MealOverviewHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetOverview([FromCurrentUser] Guid userId, [FromQuery] GetMealsOverviewHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static value => value.ToHttpResponse());

    [HttpGet]
    [ProducesResponseType<PagedHttpResponse<MealHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetPage([FromCurrentUser] Guid userId, [FromQuery] GetMealsHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static value => value.ToHttpResponse());

    [HttpGet("{id:guid}")]
    [ProducesResponseType<MealHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetById(Guid id, [FromCurrentUser] Guid userId) =>
        HandleOk(id.ToQuery(userId), static value => value.ToHttpResponse());

    [HttpPost]
    [EnableIdempotency(ReplayCommitted = true)]
    [RequestSizeLimit(PresentationRequestLimits.RichWritePayloadBytes)]
    [RejectOversizedRequest(PresentationRequestLimits.RichWritePayloadBytes)]
    [ProducesResponseType<MealHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status413PayloadTooLarge)]
    public Task<IActionResult> Create([FromCurrentUser] Guid userId, [FromBody] CreateMealHttpRequest request) =>
        HandleCreated(
            request.ToCommand(userId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            nameof(GetById),
            static value => new { id = value.Id },
            static value => value.ToHttpResponse());

    [HttpPatch("{id:guid}")]
    [RequestSizeLimit(PresentationRequestLimits.RichWritePayloadBytes)]
    [RejectOversizedRequest(PresentationRequestLimits.RichWritePayloadBytes)]
    [ProducesResponseType<MealHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status413PayloadTooLarge)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Update(
        Guid id,
        [FromCurrentUser] Guid userId,
        [FromQuery, BindRequired] string expectedRevision,
        [FromBody] UpdateMealHttpRequest request) =>
        HandleOk(request.ToCommand(userId, id, expectedRevision), static value => value.ToHttpResponse());

    [HttpPost("{id:guid}/repeat")]
    [EnableIdempotency(ReplayCommitted = true)]
    [ProducesResponseType<MealHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Repeat(Guid id, [FromCurrentUser] Guid userId, [FromBody] RepeatMealHttpRequest request) =>
        HandleCreated(
            request.ToRepeatCommand(userId, id) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            nameof(GetById),
            static value => new { id = value.Id },
            static value => value.ToHttpResponse());

    [HttpPost("repeat-day")]
    [EnableIdempotency(ReplayCommitted = true)]
    [RequestSizeLimit(PresentationRequestLimits.RichWritePayloadBytes)]
    [RejectOversizedRequest(PresentationRequestLimits.RichWritePayloadBytes)]
    [ProducesResponseType<RepeatedMealDayHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    [ProducesApiErrorResponse(StatusCodes.Status413PayloadTooLarge)]
    public Task<IActionResult> RepeatDay([FromCurrentUser] Guid userId, [FromBody] RepeatMealDayHttpRequest request) =>
        HandleOk(
            request.ToCommand(userId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => value.ToHttpResponse());

    [HttpPost("repeat-day/undo")]
    [RequestSizeLimit(PresentationRequestLimits.RichWritePayloadBytes)]
    [RejectOversizedRequest(PresentationRequestLimits.RichWritePayloadBytes)]
    [ProducesResponseType<UndoneMealDayHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    [ProducesApiErrorResponse(StatusCodes.Status413PayloadTooLarge)]
    public Task<IActionResult> UndoRepeatedDay([FromCurrentUser] Guid userId, [FromBody] UndoRepeatedMealDayHttpRequest request) =>
        HandleOk(request.ToCommand(userId), static count => new UndoneMealDayHttpResponse(count));

    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Delete(Guid id, [FromCurrentUser] Guid userId, [FromQuery, BindRequired] string expectedRevision) =>
        HandleNoContent(id.ToDeleteCommand(userId, expectedRevision));

}
