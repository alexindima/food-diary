using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Controllers;

public sealed partial class MealPlansController {
    [HttpGet("{id:guid}/shopping-list")]
    [ProducesResponseType<IReadOnlyList<PlannedIngredientHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> PreviewShoppingList([FromCurrentUser] Guid userId, Guid id,
        [FromQuery, OpenApiNumericRange(1, PlanDurationDays.MaximumDays)] int? fromDay = null,
        [FromQuery, OpenApiNumericRange(1, PlanDurationDays.MaximumDays)] int? dayCount = null) =>
        HandleOk(userId.ToPreviewShoppingListQuery(id, fromDay, dayCount), static items => items.ToHttpResponse());
}
