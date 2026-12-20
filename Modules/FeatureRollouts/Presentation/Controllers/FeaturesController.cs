using FoodDiary.Mediator;
using FoodDiary.Modules.FeatureRollouts.Presentation.Mappings;
using FoodDiary.Modules.FeatureRollouts.Presentation.Responses;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.FeatureRollouts.Presentation.Controllers;

[ApiController]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[Route("api/v{version:apiVersion}/features")]
[Authorize]
public sealed class FeaturesController(ISender mediator) : BaseApiController(mediator) {
    [HttpGet]
    [ProducesResponseType<EnabledFeaturesHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> GetFeatures([FromCurrentUser] Guid userId) =>
        HandleOk(userId.ToEnabledFeaturesQuery(), static features => features.ToHttpResponse());
}
