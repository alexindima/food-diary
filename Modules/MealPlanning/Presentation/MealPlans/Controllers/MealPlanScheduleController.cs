using FoodDiary.Mediator;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Requests;
using FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Responses;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.MealPlanning.Presentation.MealPlans.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/meal-plans")]
[Tags("MealPlans")]
public sealed class MealPlanScheduleController(ISender mediator) : AuthorizedController(mediator) {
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
}
