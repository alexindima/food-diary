using FoodDiary.Mediator;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Mappings;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Requests;
using FoodDiary.Modules.Identity.Presentation.Features.Auth.Responses;
using FoodDiary.Modules.Users.Presentation.Contracts.Responses;
using FoodDiary.Modules.Users.Presentation.Mappings.Mappings;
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
[Route("api/v{version:apiVersion}/auth/facebook")]
[RequestSizeLimit(AuthRequestLimits.MaxPayloadBytes)]
[RejectOversizedRequest(AuthRequestLimits.MaxPayloadBytes)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
[ProducesApiErrorResponse(StatusCodes.Status401Unauthorized)]
[ProducesApiErrorResponse(StatusCodes.Status413PayloadTooLarge)]
[ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
public sealed class AuthFacebookController(ISender mediator) : BaseApiController(mediator) {
    [AllowAnonymous]
    [HttpGet("configuration")]
    [EnableRateLimiting(PresentationPolicyNames.AuthConfigurationRateLimitPolicyName)]
    [ProducesResponseType<FacebookConfigurationHttpResponse>(StatusCodes.Status200OK)]
    public Task<IActionResult> Configuration() =>
        HandleOk(FacebookHttpMappings.ToConfigurationQuery(), static enabled => new FacebookConfigurationHttpResponse(enabled));

    [Authorize]
    [BlockImpersonatedAccess]
    [HttpGet("status")]
    [ProducesResponseType<FacebookStatusHttpResponse>(StatusCodes.Status200OK)]
    public Task<IActionResult> Status([FromCurrentUser] Guid userId) =>
        HandleOk(userId.ToGetFacebookStatusQuery(), static value => new FacebookStatusHttpResponse(value.Enabled, value.Linked));

    [AllowAnonymous]
    [HttpPost("start")]
    [EnableRateLimiting(PresentationPolicyNames.AuthRateLimitPolicyName)]
    [ProducesResponseType<FacebookAuthorizationHttpResponse>(StatusCodes.Status200OK)]
    public Task<IActionResult> Start([FromBody] StartFacebookHttpRequest request) =>
        HandleOk(request.ToCommand(HttpContext), value => value.ToHttpResponse(HttpContext, request.Link));

    [AllowAnonymous]
    [HttpPost]
    [EnableRateLimiting(PresentationPolicyNames.AuthRateLimitPolicyName)]
    [ProducesResponseType<AuthenticationHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Login([FromBody] FacebookLoginHttpRequest request) =>
        HandleOk(request.ToCommand(HttpContext), static value => value.ToHttpResponse());

    [Authorize]
    [Authorize(Policy = PresentationPolicyNames.ConfirmAdminCredentialsPolicyName)]
    [BlockImpersonatedAccess]
    [HttpPost("link")]
    [EnableRateLimiting(PresentationPolicyNames.AuthRateLimitPolicyName)]
    [ProducesResponseType<UserHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Link([FromCurrentUser] Guid userId, [FromBody] FacebookLinkHttpRequest request) =>
        HandleOk(request.ToCommand(HttpContext, userId), static value => value.ToHttpResponse());
}
