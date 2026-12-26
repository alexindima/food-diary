using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Modules.Cycles.Presentation.Mappings;
using FoodDiary.Modules.Cycles.Presentation.Mappings.Mappings;
using FoodDiary.Modules.Cycles.Presentation.Requests;
using FoodDiary.Modules.Cycles.Presentation.Contracts.Responses;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Security;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using System.ComponentModel.DataAnnotations;

namespace FoodDiary.Modules.Cycles.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/cycles")]
public sealed class CyclesController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet("current")]
    [ProducesResponseType<CycleHttpResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public Task<IActionResult> GetCurrent([FromCurrentUser] Guid userId) =>
        HandleOptional(userId.ToCurrentQuery(), static value => value?.ToHttpResponse());

    [HttpGet("privacy")]
    [BlockImpersonatedAccess]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType<CyclePrivacyHttpResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public Task<IActionResult> GetPrivacy([FromCurrentUser] Guid userId) =>
        HandleOptional(userId.ToPrivacyQuery(), static value => value?.ToHttpResponse());

    [HttpGet("current/nutrition-summary")]
    [ProducesResponseType<CycleNutritionSummaryHttpResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetNutritionSummary(
        [FromCurrentUser] Guid userId,
        [FromQuery] DateTime dateFrom,
        [FromQuery] DateTime dateTo,
        [FromQuery, MaxLength(100)] string? timeZoneId = null) =>
        HandleOptional(userId.ToNutritionSummaryQuery(dateFrom, dateTo, timeZoneId), static value => value?.ToHttpResponse());

    [HttpPost]
    [ProducesResponseType<CycleHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    [BlockImpersonatedAccess]
    public Task<IActionResult> Create([FromCurrentUser] Guid userId, [FromBody] CreateCycleHttpRequest request) =>
        HandleOk(request.ToCommand(userId), static value => value.ToHttpResponse());

    [HttpDelete("{cycleProfileId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Delete(Guid cycleProfileId, [FromCurrentUser] Guid userId) =>
        HandleNoContent(cycleProfileId.ToDeleteCommand(userId));

    [HttpPut("{cycleProfileId:guid}/settings")]
    [ProducesResponseType<CycleHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> UpdateSettings(
        Guid cycleProfileId,
        [FromCurrentUser] Guid userId,
        [FromBody] UpdateCycleSettingsHttpRequest request) =>
        HandleOk(request.ToCommand(userId, cycleProfileId), static value => value.ToHttpResponse());

    [HttpPut("{cycleProfileId:guid}/consents/{purpose:int}")]
    [ProducesResponseType<CycleHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    [BlockImpersonatedAccess]
    public Task<IActionResult> UpdateConsent(
        Guid cycleProfileId,
        int purpose,
        [FromCurrentUser] Guid userId,
        [FromBody] UpdateCycleConsentHttpRequest request) =>
        HandleOk(request.ToCommand(userId, cycleProfileId, purpose), static value => value.ToHttpResponse());

}
