using FoodDiary.Modules.Recipes.Presentation.Mappings;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;

using FoodDiary.Modules.Recipes.Presentation.Requests;
using FoodDiary.Modules.Recipes.Presentation.Responses;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace FoodDiary.Modules.Recipes.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/recipes")]
public sealed class RecipesController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<PagedHttpResponse<RecipeHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetPage([FromCurrentUser] Guid userId, [FromQuery] GetRecipesHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static value => value.ToHttpResponse());

    [HttpGet("overview")]
    [ProducesResponseType<RecipeOverviewHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetOverview([FromCurrentUser] Guid userId, [FromQuery] GetRecipesOverviewHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static value => value.ToHttpResponse());

    [HttpGet("recent")]
    [ProducesResponseType<List<RecipeHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetRecent([FromCurrentUser] Guid userId, [FromQuery] GetRecentRecipesHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static value => value.Select(x => x.ToHttpResponse()).ToList());

    [HttpGet("{id:guid}")]
    [ProducesResponseType<RecipeHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetById(Guid id, [FromCurrentUser] Guid userId, [FromQuery] bool includePublic = true,
        [FromQuery] bool includeDraft = true) =>
        HandleOk(id.ToQuery(userId, includePublic, includeDraft), static value => value.ToHttpResponse());

    [HttpPost]
    [EnableIdempotency(ReplayCommitted = true)]
    [RequestSizeLimit(PresentationRequestLimits.RichWritePayloadBytes)]
    [RejectOversizedRequest(PresentationRequestLimits.RichWritePayloadBytes)]
    [ProducesResponseType<RecipeHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    [ProducesApiErrorResponse(StatusCodes.Status413PayloadTooLarge)]
    public Task<IActionResult> Create([FromCurrentUser] Guid userId, [FromBody] CreateRecipeHttpRequest request) =>
        HandleCreated(
            request.ToCommand(userId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            nameof(GetById),
            static value => new { id = value.Id },
            static value => value.ToHttpResponse());

    [HttpPatch("{id:guid}")]
    [RequestSizeLimit(PresentationRequestLimits.RichWritePayloadBytes)]
    [RejectOversizedRequest(PresentationRequestLimits.RichWritePayloadBytes)]
    [ProducesResponseType<RecipeHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    [ProducesApiErrorResponse(StatusCodes.Status413PayloadTooLarge)]
    public Task<IActionResult> Update(
        Guid id,
        [FromCurrentUser] Guid userId,
        [FromQuery, BindRequired] string expectedRevision,
        [FromBody] UpdateRecipeHttpRequest request) =>
        HandleOk(request.ToCommand(userId, id, expectedRevision), static value => value.ToHttpResponse());

    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Delete(Guid id, [FromCurrentUser] Guid userId) =>
        HandleNoContent(id.ToDeleteCommand(userId));

    [HttpPost("{id:guid}/duplicate")]
    [EnableIdempotency(ReplayCommitted = true)]
    [ProducesResponseType<RecipeHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Duplicate(Guid id, [FromCurrentUser] Guid userId) =>
        HandleOk(
            id.ToDuplicateCommand(userId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => value.ToHttpResponse());
}
