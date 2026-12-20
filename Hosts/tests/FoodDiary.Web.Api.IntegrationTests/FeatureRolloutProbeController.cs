using Asp.Versioning;
using FoodDiary.Presentation.Api.Authorization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Web.Api.IntegrationTests;

[ApiController]
[ApiVersionNeutral]
[ApiExplorerSettings(IgnoreApi = true)]
[Authorize]
[Route("api/v1/test-feature")]
[ExcludeFromCodeCoverage]
public sealed class FeatureRolloutProbeController : ControllerBase {
    internal const string Key = "test-rollout";
    internal const string UnknownKey = "test-unregistered";

    [HttpGet]
    [RequireFeature(Key)]
    public IActionResult Protected() => NoContent();

    [HttpGet("unregistered")]
    [RequireFeature(UnknownKey)]
    public IActionResult Unregistered() => NoContent();
}
