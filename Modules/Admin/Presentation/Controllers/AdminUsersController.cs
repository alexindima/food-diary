using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Modules.Admin.Presentation.Mappings;
using FoodDiary.Modules.Admin.Presentation.Requests;
using FoodDiary.Modules.Admin.Presentation.Responses;
using FoodDiary.Modules.Admin.Application.Commands.QueueAdminDiaryFeedback;
using FoodDiary.Modules.Admin.Application.Queries.GetAdminDiaryFeedbackPreview;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Admin.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/admin/users")]
[Authorize(Roles = PresentationRoleNames.Admin)]
public sealed class AdminUsersController(ISender mediator) : BaseApiController(mediator) {
    [HttpGet]
    [ProducesResponseType<PagedHttpResponse<AdminUserHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetUsers([FromQuery] GetAdminUsersHttpQuery query) =>
        HandleOk(query.ToQuery(), static value => value.ToHttpResponse());

    [HttpGet("{id:guid}")]
    [ProducesResponseType<AdminUserHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetUser(Guid id) =>
        HandleOk(id.ToAdminUserQuery(), static value => value.ToHttpResponse());

    [HttpGet("{id:guid}/diary-feedback")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType<AdminDiaryFeedbackPreviewHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetDiaryFeedbackPreview(Guid id) =>
        HandleOk(new GetAdminDiaryFeedbackPreviewQuery(id), static preview => new AdminDiaryFeedbackPreviewHttpResponse(
            preview.Status, preview.Recipient, preview.Language, preview.Subject, preview.HtmlBody, preview.TextBody, preview.ConfirmationToken));

    [HttpPost("{id:guid}/diary-feedback")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> QueueDiaryFeedback(Guid id, [FromCurrentUser] Guid actorUserId, [FromBody] AdminDiaryFeedbackConfirmHttpRequest request) =>
        HandleNoContent(new QueueAdminDiaryFeedbackCommand(id, actorUserId, request.ConfirmationToken));

    [HttpGet("{id:guid}/role-audit")]
    [ProducesResponseType<IReadOnlyList<AdminUserRoleAuditEventHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetUserRoleAudit(Guid id, [FromQuery] GetAdminUserRoleAuditHttpQuery query) =>
        HandleOk(query.ToRoleAuditQuery(id), static value => value.Select(item => item.ToHttpResponse()).ToList());

    [HttpGet("impersonation-sessions")]
    [ProducesResponseType<PagedHttpResponse<AdminImpersonationSessionHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetImpersonationSessions([FromQuery] GetAdminImpersonationSessionsHttpQuery query) =>
        HandleOk(query.ToQuery(), static value => value.ToImpersonationSessionsHttpResponse());

    [HttpGet("login-events")]
    [ProducesResponseType<PagedHttpResponse<AdminUserLoginEventHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetLoginEvents([FromQuery] GetAdminUserLoginEventsHttpQuery query) =>
        HandleOk(query.ToQuery(), static value => value.ToLoginEventsHttpResponse());

    [HttpGet("login-summary")]
    [ProducesResponseType<IReadOnlyList<AdminUserLoginDeviceSummaryHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetLoginSummary([FromQuery] GetAdminUserLoginSummaryHttpQuery query) =>
        HandleOk(query.ToQuery(), static value => value.Select(item => item.ToHttpResponse()).ToList());

    [HttpPatch("{id:guid}")]
    [ProducesResponseType<AdminUserHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> UpdateUser(
        Guid id,
        [FromCurrentUser] Guid actorUserId,
        [FromBody] AdminUserUpdateHttpRequest request) =>
        HandleOk(request.ToCommand(id, actorUserId), static value => value.ToHttpResponse());

    [HttpPost("{id:guid}/impersonation")]
    [ProducesResponseType<AdminImpersonationStartHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> StartImpersonation(
        Guid id,
        [FromCurrentUser] Guid actorUserId,
        [FromCurrentRefreshSession] Guid actorSessionId,
        [FromBody] AdminImpersonationStartHttpRequest request) =>
        HandleOk(
            request.ToCommand(
                actorUserId,
                id,
                HttpContext.Connection.RemoteIpAddress?.ToString(),
                Request.Headers.UserAgent.ToString(),
                actorSessionId),
            static value => value.ToHttpResponse());
}
