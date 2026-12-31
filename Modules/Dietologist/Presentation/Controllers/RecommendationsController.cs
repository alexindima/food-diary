using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Modules.Dietologist.Presentation.Mappings;
using FoodDiary.Modules.Dietologist.Presentation.Responses;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Requests;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace FoodDiary.Modules.Dietologist.Presentation.Controllers;

[ApiController]
[Route("api/v{version:apiVersion}/recommendations")]
public sealed class RecommendationsController(ISender mediator) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<List<RecommendationHttpResponse>>(StatusCodes.Status200OK)]
    public Task<IActionResult> GetMyRecommendations(
        [FromCurrentUser] Guid userId,
        [FromQuery] GetRecommendationsHttpQuery? query = null,
        [FromQuery] Guid? recommendationId = null,
        [FromQuery] bool? archived = null,
        [FromQuery] bool unreadOnly = false) =>
        HandleOk(userId.ToMyRecommendationsQuery(query?.Page ?? 1, query?.Limit ?? 50, recommendationId, archived, unreadOnly),
            static value => value.Select(x => x.ToHttpResponse()).ToList());

    [HttpPut("{recommendationId:guid}/read")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> MarkAsRead(Guid recommendationId, [FromCurrentUser] Guid userId, [FromQuery] Guid? lastCommentId = null) =>
        HandleNoContent(recommendationId.ToMarkReadCommand(userId, lastCommentId));

    [HttpGet("{recommendationId:guid}/comments")]
    [ProducesResponseType<PagedHttpResponse<RecommendationCommentHttpResponse>>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetComments(
        Guid recommendationId,
        [FromCurrentUser] Guid userId,
        [FromQuery] OffsetPaginationHttpQuery pagination,
        [FromQuery] bool newestFirst = false) =>
        HandleOk(
            recommendationId.ToRecommendationCommentsQuery(userId, pagination.Page, pagination.Limit, newestFirst),
            static value => new PagedHttpResponse<RecommendationCommentHttpResponse>(
                value.Data.Select(comment => comment.ToHttpResponse()).ToArray(), value.Page, value.Limit, value.TotalPages, value.TotalItems));

    [HttpPost("{recommendationId:guid}/comments")]
    [EnableIdempotency(ReplayCommitted = true)]
    [ProducesResponseType<RecommendationCommentHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> CreateComment(
        Guid recommendationId,
        [FromCurrentUser] Guid userId,
        [FromBody] CreateRecommendationCommentHttpRequest request) =>
        HandleCreated(
            request.ToCommand(userId, recommendationId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => value.ToHttpResponse());
}
