using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Mappings;
using System.ComponentModel.DataAnnotations;
using FoodDiary.Presentation.Api.Controllers;

using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Responses;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Requests;
using ShoppingListResponseMappings = FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Mappings.ShoppingListHttpResponseMappings;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/meal-plans")]
public sealed partial class MealPlansController(ISender mediator) : AuthorizedController(mediator) {
    private const int MaximumDietTypeLength = 32;

    [HttpGet("active")]
    [ProducesResponseType<MealPlanHttpResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public Task<IActionResult> GetActive([FromCurrentUser] Guid userId) =>
        HandleOptional(userId.ToActiveMealPlanQuery(), static value => value?.ToHttpResponse());

    [HttpPost("{id:guid}/start")]
    [ProducesResponseType<MealPlanHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Start(
        [FromCurrentUser] Guid userId, Guid id, [FromBody] StartMealPlanHttpRequest request) =>
        HandleOk(request.ToStartMealPlanCommand(userId, id), static value => value.ToHttpResponse());

    [HttpPost("{id:guid}/finish")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Finish(
        [FromCurrentUser] Guid userId, Guid id, [FromBody] FinishMealPlanHttpRequest request) =>
        HandleNoContent(request.ToFinishMealPlanCommand(userId, id));

    [HttpPost("preview")]
    [ProducesResponseType<PersonalPlanPreviewHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Preview([FromCurrentUser] Guid userId, [FromBody] CreatePersonalMealPlanHttpRequest request) =>
        HandleOk(request.ToPreviewQuery(userId), static preview => preview.ToHttpResponse());

    [HttpPost]
    [EnableIdempotency(ReplayCommitted = true)]
    [ProducesResponseType<MealPlanHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Create([FromCurrentUser] Guid userId, [FromBody] CreatePersonalMealPlanHttpRequest request) =>
        HandleCreated(
            request.ToCreateCommand(userId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static plan => plan.ToHttpResponse());

    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Delete(
        [FromCurrentUser] Guid userId, Guid id, [FromQuery, BindRequired] string expectedScheduleRevision) =>
        HandleNoContent(userId.ToDeleteMealPlanCommand(id, expectedScheduleRevision));

    [HttpGet]
    [ProducesResponseType<PagedHttpResponse<MealPlanSummaryHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetPage(
        [FromCurrentUser] Guid userId,
        [FromQuery, MaxLength(MaximumDietTypeLength)] string? dietType = null,
        [FromQuery] OffsetPaginationHttpQuery? pagination = null,
        [FromQuery] bool? isCurated = null) =>
        HandleOk(userId.ToQuery(dietType, pagination?.Page ?? 1, pagination?.Limit ?? 20, isCurated), static value => new PagedHttpResponse<MealPlanSummaryHttpResponse>(
            value.Data.ToHttpResponse(), value.Page, value.Limit, value.TotalPages, value.TotalItems));

    [HttpGet("{id:guid}")]
    [ProducesResponseType<MealPlanHttpResponse>(StatusCodes.Status200OK)]
    public Task<IActionResult> GetById(
        [FromCurrentUser] Guid userId,
        Guid id) =>
        HandleOk(userId.ToGetByIdQuery(id), static value => value.ToHttpResponse());

    [HttpPost("{id:guid}/adopt")]
    [ProducesResponseType<MealPlanHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [EnableIdempotency(ReplayCommitted = true)]
    public Task<IActionResult> Adopt(
        [FromCurrentUser] Guid userId,
        Guid id) =>
        HandleCreated(
            userId.ToAdoptCommand(id) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => value.ToHttpResponse());

    [HttpPost("{id:guid}/shopping-list")]
    [ProducesResponseType<ShoppingListHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [EnableIdempotency(ReplayCommitted = true)]
    public Task<IActionResult> GenerateShoppingList(
        [FromCurrentUser] Guid userId,
        Guid id,
        [FromQuery] int? fromDay = null,
        [FromQuery] int? dayCount = null) =>
        HandleCreated(
            userId.ToGenerateShoppingListCommand(id, fromDay, dayCount) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => ShoppingListResponseMappings.ToHttpResponse(value));
}
