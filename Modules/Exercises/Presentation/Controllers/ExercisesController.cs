using FoodDiary.Modules.Exercises.Presentation.Mappings;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Modules.Exercises.Presentation.Requests;
using FoodDiary.Modules.Exercises.Presentation.Responses;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Exercises.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/exercises")]
public sealed class ExercisesController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<IReadOnlyList<ExerciseEntryHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetByDateRange(
        [FromCurrentUser] Guid userId,
        [FromQuery] DateTime dateFrom,
        [FromQuery] DateTime dateTo) =>
        HandleOk(userId.ToQuery(dateFrom, dateTo), static value => value.ToHttpResponse());

    [HttpPost]
    [EnableIdempotency(ReplayCommitted = true)]
    [ProducesResponseType<ExerciseEntryHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> Create(
        [FromCurrentUser] Guid userId,
        [FromBody] CreateExerciseEntryHttpRequest request) =>
        HandleCreated(
            request.ToCommand(userId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => value.ToHttpResponse());

    [HttpPut("{id:guid}")]
    [ProducesResponseType<ExerciseEntryHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Update(
        [FromCurrentUser] Guid userId,
        Guid id,
        [FromBody] UpdateExerciseEntryHttpRequest request) =>
        HandleOk(request.ToCommand(userId, id), static value => value.ToHttpResponse());

    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public Task<IActionResult> Delete(
        [FromCurrentUser] Guid userId,
        Guid id) =>
        HandleNoContent(userId.ToDeleteCommand(id));
}
