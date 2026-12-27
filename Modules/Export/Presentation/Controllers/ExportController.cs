using System.ComponentModel.DataAnnotations;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Modules.Export.Presentation.Mappings;
using FoodDiary.Modules.Export.Presentation.Requests;
using FoodDiary.Modules.Export.Presentation.Responses;
using FoodDiary.Presentation.Api.Security;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Export.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/export")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ExportController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet("personal-data")]
    [ProducesFileResponse("application/zip")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    [EnableRateLimiting(PresentationPolicyNames.ExportRateLimitPolicyName)]
    [BlockImpersonatedAccess]
    public Task<IActionResult> ExportPersonalData([FromCurrentUser] Guid userId) => HandleFile(ExportHttpMappings.ToPersonalDataQuery(userId));

    [HttpGet("diary")]
    [ProducesFileResponse("text/csv", "application/pdf")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    [EnableRateLimiting(PresentationPolicyNames.ExportRateLimitPolicyName)]
    public Task<IActionResult> ExportDiary(
        [FromCurrentUser] Guid userId,
        [FromQuery] DateTime dateFrom,
        [FromQuery] DateTime dateTo,
        [FromQuery, MaxLength(ExportRequestLimits.MaximumFormatLength), RegularExpression("^(?i:csv|pdf)$", ErrorMessage = "Format must be csv or pdf.")] string format = "csv",
        [FromQuery, MaxLength(ExportRequestLimits.MaximumLocaleLength)] string? locale = null,
        [FromQuery, Range(ExportRequestLimits.MinimumTimeZoneOffsetMinutes, ExportRequestLimits.MaximumTimeZoneOffsetMinutes)] int? timeZoneOffsetMinutes = null,
        [FromQuery, MaxLength(ExportRequestLimits.MaximumReportOriginLength)] string? reportOrigin = null,
        [FromQuery, MaxLength(100)] string? timeZoneId = null,
        [FromQuery] bool dateToExclusive = false) =>
        HandleFile(ExportHttpMappings.ToQuery(
            userId, dateFrom, dateTo, format, locale, timeZoneOffsetMinutes, reportOrigin, timeZoneId, dateToExclusive));

    [HttpGet("cycle")]
    [ProducesFileResponse("text/csv")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    [EnableRateLimiting(PresentationPolicyNames.ExportRateLimitPolicyName)]
    public Task<IActionResult> ExportCycle(
        [FromCurrentUser] Guid userId,
        [FromQuery] DateTime dateFrom,
        [FromQuery] DateTime dateTo,
        [FromQuery, Range(ExportRequestLimits.MinimumTimeZoneOffsetMinutes, ExportRequestLimits.MaximumTimeZoneOffsetMinutes)] int? timeZoneOffsetMinutes = null) =>
        HandleFile(ExportHttpMappings.ToCycleQuery(userId, dateFrom, dateTo, timeZoneOffsetMinutes));

    [HttpPost("cycle/sensitive/code")]
    [ProducesResponseType<CycleExportCodeHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    [ProducesApiErrorResponse(StatusCodes.Status502BadGateway)]
    [EnableRateLimiting(PresentationPolicyNames.SecretVerificationRateLimitPolicyName)]
    [BlockImpersonatedAccess]
    public Task<IActionResult> RequestCycleExportCode(
        [FromCurrentUser] Guid userId,
        [FromBody] RequestCycleExportCodeHttpRequest request) =>
        HandleOk(ExportHttpMappings.ToRequestCodeCommand(userId, request), ExportHttpMappings.ToCodeResponse);

    [HttpPost("cycle/sensitive")]
    [ProducesFileResponse("text/csv")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    [EnableRateLimiting(PresentationPolicyNames.SecretVerificationRateLimitPolicyName)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [BlockImpersonatedAccess]
    public Task<IActionResult> ExportSensitiveCycle(
        [FromCurrentUser] Guid userId,
        [FromBody] SensitiveCycleExportHttpRequest request) =>
        request.ChallengeId is { } id && string.IsNullOrEmpty(request.CurrentPassword)
            ? HandleFile(ExportHttpMappings.ToConfirmCommand(userId, id, request))
            : HandleFile(ExportHttpMappings.ToSensitiveCycleQuery(
                userId,
                request.DateFrom,
                request.DateTo,
                request.CurrentPassword,
                request.TimeZoneOffsetMinutes));
}
