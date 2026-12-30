using FoodDiary.Mediator;
using FoodDiary.Modules.Meals.Presentation.Mappings;
using FoodDiary.Modules.Meals.Presentation.Requests;
using FoodDiary.Modules.Meals.Presentation.Responses;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace FoodDiary.Modules.Meals.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/meals/planned")]
public sealed class PlannedMealsController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<IReadOnlyList<PlannedMealHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetEntries([FromCurrentUser] Guid userId, [FromQuery] GetPlannedMealsHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static entries => entries.Select(entry => entry.ToHttpResponse()).ToList());

    [HttpPost]
    [EnableIdempotency]
    [ProducesResponseType<PlannedMealHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Create([FromCurrentUser] Guid userId, [FromBody] CreatePlannedMealHttpRequest request) =>
        HandleCreated(request.ToCommand(userId), static entry => entry.ToHttpResponse());

    [HttpPatch("{id:guid}")]
    [ProducesResponseType<PlannedMealHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Update(
        Guid id,
        [FromCurrentUser] Guid userId,
        [FromQuery, BindRequired] string expectedRevision,
        [FromBody] UpdatePlannedMealHttpRequest request) =>
        HandleOk(request.ToCommand(userId, id, expectedRevision), static entry => entry.ToHttpResponse());

    [HttpGet("products")]
    [ProducesResponseType<IReadOnlyList<PlannedProductHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetProducts([FromCurrentUser] Guid userId, [FromQuery] GetPlannedMealsHttpQuery query) =>
        HandleOk(query.ToProductQuery(userId), static entries => entries.Select(entry => entry.ToHttpResponse()).ToList());

    [HttpPost("products")]
    [EnableIdempotency]
    [ProducesResponseType<PlannedProductHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> CreateProduct([FromCurrentUser] Guid userId, [FromBody] CreatePlannedProductHttpRequest request) =>
        HandleCreated(request.ToCommand(userId), static entry => entry.ToHttpResponse());

    [HttpPatch("products/{id:guid}")]
    [ProducesResponseType<PlannedProductHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> UpdateProduct(
        Guid id,
        [FromCurrentUser] Guid userId,
        [FromQuery, BindRequired] string expectedRevision,
        [FromBody] UpdatePlannedProductHttpRequest request) =>
        HandleOk(request.ToCommand(userId, id, expectedRevision), static entry => entry.ToHttpResponse());

    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Delete(Guid id, [FromCurrentUser] Guid userId, [FromQuery, BindRequired] string expectedRevision) =>
        HandleNoContent(id.ToDeletePlannedMealCommand(userId, expectedRevision));
}
