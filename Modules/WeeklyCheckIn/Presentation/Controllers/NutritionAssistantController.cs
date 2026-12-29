using FoodDiary.Mediator;
using FoodDiary.Modules.WeeklyCheckIn.Application.Services.Assistant;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Mappings;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/nutrition-assistant")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class NutritionAssistantController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet("availability")]
    [ProducesResponseType<AssistantAvailabilityHttpResponse>(StatusCodes.Status200OK)]
    public Task<IActionResult> Availability([FromCurrentUser] Guid userId) =>
        HandleOk(AssistantHttpMappings.ToAvailabilityQuery(userId), static state => state.ToHttpResponse());

    [HttpGet]
    [RequireFeature(AssistantFeature.Key)]
    [ProducesResponseType<AssistantStateHttpResponse>(StatusCodes.Status200OK)]
    public Task<IActionResult> Get([FromCurrentUser] Guid userId) =>
        HandleOk(AssistantHttpMappings.ToAssistantQuery(userId), static state => state.ToHttpResponse());

    [HttpPost("settings")]
    [RequireFeature(AssistantFeature.Key)]
    [EnableRateLimiting(PresentationPolicyNames.FoodDataRateLimitPolicyName)]
    [ProducesResponseType<AssistantStateHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Settings([FromCurrentUser] Guid userId, [FromBody] AssistantSettingsHttpRequest request) =>
        HandleOk(request.ToCommand(userId), static state => state.ToHttpResponse());

    [HttpPost("manage")]
    [RequireFeature(AssistantFeature.Key)]
    [EnableRateLimiting(PresentationPolicyNames.FoodDataRateLimitPolicyName)]
    [ProducesResponseType<AssistantStateHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Manage([FromCurrentUser] Guid userId, [FromBody] ManageAssistantHttpRequest request) =>
        HandleOk(request.ToCommand(userId), static state => state.ToHttpResponse());

    [HttpPost("messages")]
    [RequireFeature(AssistantFeature.Key)]
    [EnableRateLimiting(PresentationPolicyNames.AiRateLimitPolicyName)]
    [ProducesResponseType<AssistantStateHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    public Task<IActionResult> Messages([FromCurrentUser] Guid userId, [FromBody] AssistantMessageHttpRequest request) =>
        HandleOk(request.ToCommand(userId), static state => state.ToHttpResponse());
}
