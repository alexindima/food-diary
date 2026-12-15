using FoodDiary.Modules.BodyMetrics.Presentation.Mappings.Features.WaistEntries.Mappings;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WaistEntries.Mappings;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WaistEntries.Requests;
using FoodDiary.Modules.BodyMetrics.Presentation.Contracts.Features.WaistEntries.Responses;
using FoodDiary.Modules.BodyMetrics.Presentation.Features.WaistEntries.Responses;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace FoodDiary.Modules.BodyMetrics.Presentation.Features.WaistEntries;

[ApiController]
[Route("api/v{version:apiVersion}/waist-entries")]
public sealed class WaistEntriesController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<List<WaistEntryHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetEntries([FromCurrentUser] Guid userId, [FromQuery] GetWaistEntriesHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static value => value.Select(item => item.ToHttpResponse()).ToList());

    [HttpGet("latest")]
    [ProducesResponseType<WaistEntryHttpResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public Task<IActionResult> GetLatest([FromCurrentUser] Guid userId) =>
        HandleOptional(userId.ToLatestQuery(), static value => value?.ToHttpResponse());

    [HttpGet("summary")]
    [ProducesResponseType<List<WaistEntrySummaryHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetSummary([FromCurrentUser] Guid userId, [FromQuery] GetWaistSummariesHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static value => value.Select(item => item.ToHttpResponse()).ToList());

    [HttpGet("page-summary")]
    [ProducesResponseType<WaistHistoryPageSummaryHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetPageSummary(
        [FromCurrentUser] Guid userId,
        [FromQuery] GetWaistHistoryPageSummaryHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static value => value.ToHttpResponse());

    [HttpPost]
    [EnableIdempotency(requireKey: true)]
    [ProducesResponseType<WaistEntryHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Create([FromCurrentUser] Guid userId, [FromBody] CreateWaistEntryHttpRequest request) =>
        HandleCreated(request.ToCommand(userId), static value => value.ToHttpResponse());

    [HttpPut("{id:guid}")]
    [ProducesResponseType<WaistEntryHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Update(
        Guid id,
        [FromCurrentUser] Guid userId,
        [FromBody] UpdateWaistEntryHttpRequest request,
        [FromQuery, BindRequired] string expectedRevision) =>
        HandleOk(request.ToCommand(userId, id, expectedRevision), static value => value.ToHttpResponse());

    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Delete(
        Guid id,
        [FromCurrentUser] Guid userId,
        [FromQuery, BindRequired] string expectedRevision) =>
        HandleNoContent(id.ToDeleteCommand(userId, expectedRevision));
}
