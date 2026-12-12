using FoodDiary.Modules.Images.Presentation.Mappings;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;

using FoodDiary.Modules.Images.Presentation.Requests;
using FoodDiary.Modules.Images.Presentation.Responses;
using FoodDiary.Presentation.Api.Policies;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace FoodDiary.Modules.Images.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/images")]
public sealed class ImagesController(ISender mediator, ImageUploadHttpProcessor upload) : AuthorizedController(mediator) {
    [HttpPost("upload-url")]
    [EnableIdempotency(ReplayExpiryProperty = nameof(GetImageUploadUrlHttpResponse.ExpiresAtUtc))]
    [ProducesResponseType<GetImageUploadUrlHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status502BadGateway)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    [EnableRateLimiting(PresentationPolicyNames.ImagesRateLimitPolicyName)]
    public Task<IActionResult> GetUploadUrl([FromCurrentUser] Guid userId, [FromBody] GetImageUploadUrlHttpRequest request) =>
        HandleOk(upload.CreateCommand(userId, request),
            static value => value.ToHttpResponse());

    [HttpPost("{assetId:guid}/confirm")]
    [EnableIdempotency]
    [ProducesResponseType<ConfirmImageUploadHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status502BadGateway)]
    [ProducesApiErrorResponse(StatusCodes.Status429TooManyRequests)]
    [EnableRateLimiting(PresentationPolicyNames.ImagesRateLimitPolicyName)]
    public Task<IActionResult> Confirm(Guid assetId, [FromCurrentUser] Guid userId) =>
        HandleOk(assetId.ToConfirmCommand(userId), static value => value.ToHttpResponse());

    [HttpGet("{assetId:guid}/content")]
    [ResponseCache(Location = ResponseCacheLocation.None, NoStore = true)]
    [ProducesResponseType<OwnedImageContentHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status502BadGateway)]
    public Task<IActionResult> GetContent(Guid assetId, [FromCurrentUser] Guid userId) =>
        HandleOk(assetId.ToOwnedContentQuery(userId), static dataUrl => new OwnedImageContentHttpResponse(dataUrl));

    [HttpDelete("{assetId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    [ProducesApiErrorResponse(StatusCodes.Status502BadGateway)]
    public Task<IActionResult> Delete(Guid assetId, [FromCurrentUser] Guid userId) =>
        HandleNoContent(assetId.ToDeleteCommand(userId));
}
