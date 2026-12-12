using FoodDiary.Modules.Products.Presentation.Mappings;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;

using FoodDiary.Modules.Products.Presentation.Requests;
using FoodDiary.Modules.Products.Presentation.Responses;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Products.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/products")]
public sealed class ProductsController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<PagedHttpResponse<ProductHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetPage([FromCurrentUser] Guid userId, [FromQuery] GetProductsHttpQuery query) =>
        HandleOk(query.ToQuery(userId) with { Language = ProductHttpResponseMappings.Language }, static value => value.ToHttpResponse());

    [HttpGet("overview")]
    [ProducesResponseType<ProductOverviewHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetOverview([FromCurrentUser] Guid userId, [FromQuery] GetProductsOverviewHttpQuery query) =>
        HandleOk(query.ToQuery(userId) with { Language = ProductHttpResponseMappings.Language }, static value => value.ToHttpResponse());

    [HttpGet("recent")]
    [ProducesResponseType<List<ProductHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetRecent([FromCurrentUser] Guid userId, [FromQuery] GetRecentProductsHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static value => value.Select(x => x.ToHttpResponse()).ToList());

    [HttpGet("{id:guid}")]
    [ProducesResponseType<ProductHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetById(Guid id, [FromCurrentUser] Guid userId) =>
        HandleOk(id.ToQuery(userId), static value => value.ToHttpResponse());

    [HttpPost]
    [EnableIdempotency(ReplayCommitted = true)]
    [ProducesResponseType<ProductHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Create([FromCurrentUser] Guid userId, [FromBody] CreateProductHttpRequest request) =>
        HandleCreated(
            request.ToCommand(userId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            nameof(GetById),
            static value => new { id = value.Id },
            static value => value.ToHttpResponse());

    [HttpPatch("{id:guid}")]
    [ProducesResponseType<ProductHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Update(Guid id, [FromCurrentUser] Guid userId, [FromBody] UpdateProductHttpRequest request) =>
        HandleOk(request.ToCommand(userId, id), static value => value.ToHttpResponse());

    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Delete(Guid id, [FromCurrentUser] Guid userId) =>
        HandleNoContent(id.ToDeleteCommand(userId));

    [HttpPost("{id:guid}/duplicate")]
    [EnableIdempotency(ReplayCommitted = true)]
    [ProducesResponseType<ProductHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Duplicate(Guid id, [FromCurrentUser] Guid userId) =>
        HandleOk(
            id.ToDuplicateCommand(userId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => value.ToHttpResponse());
}
