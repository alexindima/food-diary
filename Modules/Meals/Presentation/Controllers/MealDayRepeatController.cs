using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Presentation.Mappings;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Responses;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Meals.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/meals")]
[Tags("Meals")]
public sealed class MealDayRepeatController(ISender mediator) : AuthorizedController(mediator) {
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
}
