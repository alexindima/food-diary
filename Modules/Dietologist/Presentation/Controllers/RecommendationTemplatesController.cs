using System.ComponentModel.DataAnnotations;
using FoodDiary.Mediator;
using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Modules.Dietologist.Presentation.Mappings;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Responses;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Requests;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Dietologist.Presentation.Controllers;

[ApiController]
[Authorize(Roles = PresentationRoleNames.Dietologist)]
[Route("api/v{version:apiVersion}/dietologist/recommendation-templates")]
public sealed class RecommendationTemplatesController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<List<RecommendationTemplateHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> Search(
        [FromCurrentUser] Guid userId,
        [FromQuery, MaxLength(DietologistRequestLimits.MaximumTemplateSearchLength)] string? search = null,
        [FromQuery] bool includeArchived = false,
        [FromQuery] OffsetPaginationHttpQuery? pagination = null) =>
        HandleOk(
            userId.ToSearchTemplatesQuery(search, includeArchived, pagination?.Page ?? 1, pagination?.Limit ?? 50),
            static value => value.Select(template => template.ToHttpResponse()).ToList());

    [HttpPost]
    [EnableIdempotency(ReplayCommitted = true)]
    [ProducesResponseType<RecommendationTemplateHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    public Task<IActionResult> Create(
        [FromCurrentUser] Guid userId,
        [FromBody] RecommendationTemplateHttpRequest request) =>
        HandleCreated(
            request.ToCreateTemplateCommand(userId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => value.ToHttpResponse());

    [HttpPut("{templateId:guid}")]
    [ProducesResponseType<RecommendationTemplateHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Update(
        Guid templateId,
        [FromCurrentUser] Guid userId,
        [FromBody] RecommendationTemplateHttpRequest request) =>
        HandleOk(request.ToUpdateTemplateCommand(templateId, userId), static value => value.ToHttpResponse());

    [HttpDelete("{templateId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Archive(Guid templateId, [FromCurrentUser] Guid userId) =>
        HandleNoContent(templateId.ToArchiveTemplateCommand(userId));
}
