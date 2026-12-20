using FoodDiary.Mediator;
using FoodDiary.Modules.FeatureRollouts.Presentation.Mappings;
using FoodDiary.Modules.FeatureRollouts.Presentation.Requests;
using FoodDiary.Modules.FeatureRollouts.Presentation.Responses;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.FeatureRollouts.Presentation.Controllers;

[ApiController]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[Route("api/v{version:apiVersion}/admin")]
[Authorize(Roles = PresentationRoleNames.Admin)]
public sealed class AdminFeaturesController(ISender mediator) : BaseApiController(mediator) {
    [HttpGet("features")]
    [ProducesResponseType<IReadOnlyList<AdminFeatureHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetFeatures([FromCurrentUser] Guid actorUserId) =>
        HandleOk(actorUserId.ToAdminFeaturesQuery(), static features => features.Select(feature => feature.ToHttpResponse()).ToList());

    [HttpPut("features/{key}")]
    [ProducesResponseType<AdminFeatureHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> SetFeatureMode(string key, [FromCurrentUser] Guid actorUserId, [FromBody] AdminFeatureModeHttpRequest request) =>
        HandleOk(request.ToCommand(actorUserId, key), static feature => feature.ToHttpResponse());

    [HttpGet("users/{id:guid}/tester")]
    [ProducesResponseType<AdminTesterHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetTester(Guid id) =>
        HandleOk(id.ToAdminTesterQuery(), static value => value.ToTesterResponse());

    [HttpPut("users/{id:guid}/tester")]
    [ProducesResponseType<AdminTesterHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> SetTester(Guid id, [FromCurrentUser] Guid actorUserId, [FromBody] AdminTesterHttpRequest request) =>
        HandleOk(request.ToCommand(actorUserId, id), static value => value.ToTesterResponse());
}
