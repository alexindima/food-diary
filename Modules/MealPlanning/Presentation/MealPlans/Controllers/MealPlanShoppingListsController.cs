using FoodDiary.Mediator;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;
using FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Responses;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using ShoppingListResponseMappings = FoodDiary.Modules.MealPlanning.Presentation.ShoppingLists.Mappings.ShoppingListHttpResponseMappings;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/meal-plans")]
[Tags("MealPlans")]
public sealed class MealPlanShoppingListsController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet("{id:guid}/shopping-list")]
    [ProducesResponseType<IReadOnlyList<PlannedIngredientHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> PreviewShoppingList([FromCurrentUser] Guid userId, Guid id,
        [FromQuery, OpenApiNumericRange(1, PlanDurationDays.MaximumDays)] int? fromDay = null,
        [FromQuery, OpenApiNumericRange(1, PlanDurationDays.MaximumDays)] int? dayCount = null) =>
        HandleOk(userId.ToPreviewShoppingListQuery(id, fromDay, dayCount), static items => items.ToHttpResponse());

    [HttpPost("{id:guid}/shopping-list")]
    [ProducesResponseType<ShoppingListHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [EnableIdempotency(ReplayCommitted = true)]
    public Task<IActionResult> GenerateShoppingList(
        [FromCurrentUser] Guid userId,
        Guid id,
        [FromQuery, OpenApiNumericRange(1, PlanDurationDays.MaximumDays)] int? fromDay = null,
        [FromQuery, OpenApiNumericRange(1, PlanDurationDays.MaximumDays)] int? dayCount = null) =>
        HandleCreated(
            userId.ToGenerateShoppingListCommand(id, fromDay, dayCount) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => ShoppingListResponseMappings.ToHttpResponse(value));
}
