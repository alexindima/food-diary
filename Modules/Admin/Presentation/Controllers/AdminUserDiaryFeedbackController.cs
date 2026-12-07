using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Presentation.Mappings;
using FoodDiary.Modules.Admin.Presentation.Requests;
using FoodDiary.Modules.Admin.Presentation.Responses;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Responses;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Admin.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/admin/users/{id:guid}/diary-feedback")]
[Authorize(Roles = PresentationRoleNames.Admin)]
public sealed class AdminUserDiaryFeedbackController(ISender mediator) : BaseApiController(mediator) {
    [HttpGet]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType<AdminDiaryFeedbackPreviewHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetDiaryFeedbackPreview(Guid id) =>
        HandleOk(id.ToDiaryFeedbackPreviewQuery(), static preview => preview.ToHttpResponse());

    [HttpPost]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> QueueDiaryFeedback(Guid id, [FromCurrentUser] Guid actorUserId, [FromBody] AdminDiaryFeedbackConfirmHttpRequest request) =>
        HandleNoContent(request.ToCommand(id, actorUserId));
}
