using FoodDiary.Mediator;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Mappings;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Security;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace FoodDiary.Modules.Identity.Presentation.Features.Auth.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/auth/passkeys")]
[RequestSizeLimit(AuthRequestLimits.MaxPayloadBytes)]
[RejectOversizedRequest(AuthRequestLimits.MaxPayloadBytes)]
[ProducesApiErrorResponse(StatusCodes.Status413PayloadTooLarge)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class AuthPasskeysController(ISender mediator) : BaseApiController(mediator) {
    [AllowAnonymous]
    [HttpPost("login/options")]
    [EnableRateLimiting(PresentationPolicyNames.PasskeyLoginRateLimitPolicyName)]
    [ProducesResponseType<PasskeyOptionsHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    public Task<IActionResult> BeginPasskeyLogin() =>
        HandleOk(HttpContext.ToBeginPasskeyLoginCommand(), static options => options.ToHttpResponse());

    [AllowAnonymous]
    [HttpPost("login/verify")]
    [EnableRateLimiting(PresentationPolicyNames.PasskeyLoginRateLimitPolicyName)]
    [ProducesResponseType<AuthenticationHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status401Unauthorized)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    public Task<IActionResult> LoginWithPasskey([FromBody] PasskeyLoginHttpRequest request) =>
        HandleOk(request.ToCommand(HttpContext), static value => value.ToHttpResponse());

    [Authorize]
    [Authorize(Policy = PresentationPolicyNames.ConfirmAdminCredentialsPolicyName)]
    [BlockImpersonatedAccess]
    [HttpPost("register/options")]
    [EnableRateLimiting(PresentationPolicyNames.AuthRateLimitPolicyName)]
    [ProducesResponseType<PasskeyOptionsHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status401Unauthorized)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    public Task<IActionResult> BeginPasskeyRegistration(
        [FromCurrentUser] Guid userId,
        [FromCurrentRefreshSession] Guid currentSessionId) =>
        HandleOk(HttpContext.ToBeginPasskeyRegistrationCommand(userId, currentSessionId), static options => options.ToHttpResponse());

    [Authorize]
    [Authorize(Policy = PresentationPolicyNames.ConfirmAdminCredentialsPolicyName)]
    [BlockImpersonatedAccess]
    [HttpPost("register/verify")]
    [EnableRateLimiting(PresentationPolicyNames.AuthRateLimitPolicyName)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status401Unauthorized)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    public Task<IActionResult> RegisterPasskey(
        [FromCurrentUser] Guid userId,
        [FromCurrentRefreshSession] Guid currentSessionId,
        [FromBody] PasskeyRegistrationHttpRequest request) =>
        HandleNoContent(request.ToCommand(HttpContext, userId, currentSessionId));

    [Authorize]
    [BlockImpersonatedAccess]
    [HttpGet]
    [ProducesResponseType<IReadOnlyList<PasskeyHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status401Unauthorized)]
    public Task<IActionResult> GetPasskeys([FromCurrentUser] Guid userId) =>
        HandleOk(userId.ToGetPasskeysQuery(), static keys => keys.Select(static key => key.ToHttpResponse()).ToArray());

    [Authorize]
    [Authorize(Policy = PresentationPolicyNames.ConfirmAdminCredentialsPolicyName)]
    [BlockImpersonatedAccess]
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status401Unauthorized)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    public Task<IActionResult> RevokePasskey(
        [FromCurrentUser] Guid userId,
        [FromCurrentRefreshSession] Guid currentSessionId,
        Guid id) =>
        HandleNoContent(userId.ToRevokePasskeyCommand(currentSessionId, id));
}
