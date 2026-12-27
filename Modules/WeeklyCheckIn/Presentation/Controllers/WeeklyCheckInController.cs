using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.DeleteWeeklyAnalysis;
using FoodDiary.Modules.WeeklyCheckIn.Application.Commands.MarkWeeklyAnalysisViewed;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalysis;
using FoodDiary.Modules.WeeklyCheckIn.Application.Queries.GetWeeklyAnalyses;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Mappings;
using FoodDiary.Presentation.Api.Controllers;

using FoodDiary.Modules.WeeklyCheckIn.Presentation.Requests;
using FoodDiary.Modules.WeeklyCheckIn.Presentation.Responses;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.OutputCaching;
using Microsoft.AspNetCore.RateLimiting;
using FoodDiary.Presentation.Api.Policies;

namespace FoodDiary.Modules.WeeklyCheckIn.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/weekly-check-in")]
public sealed class WeeklyCheckInController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [EnableRateLimiting(PresentationPolicyNames.FoodDataRateLimitPolicyName)]
    [OutputCache(PolicyName = PresentationPolicyNames.UserScopedCachePolicyName)]
    [ProducesResponseType<WeeklyCheckInHttpResponse>(StatusCodes.Status200OK)]
    public Task<IActionResult> Get([FromCurrentUser] Guid userId, [FromQuery] GetWeeklyCheckInHttpQuery query) =>
        HandleOk(query.ToQuery(userId), static value => value.ToHttpResponse());

    [HttpGet("analyses")]
    [EnableRateLimiting(PresentationPolicyNames.FoodDataRateLimitPolicyName)]
    [ProducesResponseType<WeeklyAnalysisHistoryHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetAnalyses([FromCurrentUser] Guid userId, [FromQuery] GetWeeklyAnalysesHttpQuery query) =>
        HandleOk(new GetWeeklyAnalysesQuery(userId, query.WeekStart, query.Before), static page => page.ToHttpResponse());

    [HttpGet("analyses/{reportId:guid}")]
    [EnableRateLimiting(PresentationPolicyNames.FoodDataRateLimitPolicyName)]
    [ProducesResponseType<WeeklyAnalysisReportHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetAnalysis([FromCurrentUser] Guid userId, [FromRoute] Guid reportId) =>
        HandleOk(new GetWeeklyAnalysisQuery(userId, reportId), static report => report.ToHttpResponse());

    [HttpPut("analyses/{reportId:guid}/viewed")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> MarkViewed([FromCurrentUser] Guid userId, [FromRoute] Guid reportId) =>
        HandleNoContent(new MarkWeeklyAnalysisViewedCommand(userId, reportId));

    [HttpDelete("analyses/{reportId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> DeleteAnalysis([FromCurrentUser] Guid userId, [FromRoute] Guid reportId) =>
        HandleNoContent(new DeleteWeeklyAnalysisCommand(userId, reportId));
}
