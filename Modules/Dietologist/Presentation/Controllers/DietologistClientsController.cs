using FoodDiary.Presentation.Api.Authorization;
using FoodDiary.Presentation.Api.Controllers;
using FoodDiary.Presentation.Api.Filters;
using FoodDiary.Modules.Dashboard.Presentation.Contracts.Responses;
using FoodDiary.Modules.Dashboard.Presentation.Mappings.Mappings;
using FoodDiary.Modules.Dietologist.Presentation.Mappings;
using FoodDiary.Modules.Dietologist.Presentation.Requests;
using FoodDiary.Modules.Dietologist.Presentation.Responses;

using FoodDiary.Presentation.Api.Responses;
using FoodDiary.Presentation.Api.Requests;
using FoodDiary.Mediator;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace FoodDiary.Modules.Dietologist.Presentation.Controllers;

[ApiController]
[Authorize(Roles = PresentationRoleNames.Dietologist)]
[Route("api/v{version:apiVersion}/dietologist/clients")]
public sealed class DietologistClientsController(ISender mediator, TimeProvider timeProvider) : AuthorizedController(mediator) {
    [HttpGet]
    [ProducesResponseType<List<ClientSummaryHttpResponse>>(StatusCodes.Status200OK)]
    public Task<IActionResult> GetMyClients(
        [FromCurrentUser] Guid userId,
        [FromQuery] OffsetPaginationHttpQuery? query = null) =>
        HandleOk(userId.ToMyClientsQuery(query?.Page ?? 1, query?.Limit ?? 50), static value => value.Select(x => x.ToHttpResponse()).ToList());

    [HttpGet("{clientUserId:guid}")]
    [ProducesResponseType<ClientProfileHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    public Task<IActionResult> GetClientProfile(Guid clientUserId, [FromCurrentUser] Guid userId) =>
        HandleOk(clientUserId.ToClientProfileQuery(userId), static value => value.ToHttpResponse());

    [HttpDelete("{clientUserId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    public Task<IActionResult> DisconnectClient(
        Guid clientUserId,
        [FromCurrentUser] Guid userId,
        [FromQuery, BindRequired] Guid expectedInvitationId) =>
        HandleNoContent(new DisconnectClientHttpRequest(clientUserId).ToCommand(userId, expectedInvitationId));

    [HttpGet("{clientUserId:guid}/dashboard")]
    [ProducesResponseType<DashboardSnapshotHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetClientDashboard(
        Guid clientUserId,
        [FromCurrentUser] Guid userId,
        [FromQuery] GetClientDashboardHttpQuery query) =>
        HandleOk(
            query.ToClientDashboardQuery(userId, clientUserId, timeProvider.GetUtcNow().UtcDateTime),
            static value => value.ToHttpResponse());

    [HttpGet("{clientUserId:guid}/goals")]
    [ProducesResponseType<ClientGoalsHttpResponse>(StatusCodes.Status200OK)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    [ProducesApiErrorResponse(StatusCodes.Status404NotFound)]
    public Task<IActionResult> GetClientGoals(Guid clientUserId, [FromCurrentUser] Guid userId) =>
        HandleOk(clientUserId.ToClientGoalsQuery(userId), static value => value.ToHttpResponse());

    [HttpPost("{clientUserId:guid}/recommendations")]
    [ProducesResponseType<RecommendationHttpResponse>(StatusCodes.Status201Created)]
    [ProducesApiErrorResponse(StatusCodes.Status400BadRequest)]
    [ProducesApiErrorResponse(StatusCodes.Status403Forbidden)]
    [ProducesApiErrorResponse(StatusCodes.Status409Conflict)]
    [EnableIdempotency(ReplayCommitted = true)]
    public Task<IActionResult> CreateRecommendation(
        Guid clientUserId,
        [FromCurrentUser] Guid userId,
        [FromBody] CreateRecommendationHttpRequest request) =>
        HandleCreated(
            request.ToCommand(userId, clientUserId) with { Operation = IdempotencyRequestContext.GetAtomicOperation(HttpContext, userId) },
            static value => value.ToHttpResponse());

    [HttpGet("{clientUserId:guid}/recommendations")]
    [ProducesResponseType<List<RecommendationHttpResponse>>(StatusCodes.Status200OK)]
    public Task<IActionResult> GetRecommendationsForClient(
        Guid clientUserId,
        [FromCurrentUser] Guid userId,
        [FromQuery] GetRecommendationsHttpQuery? query = null,
        [FromQuery] Guid? recommendationId = null) =>
        HandleOk(clientUserId.ToRecommendationsForClientQuery(userId, query?.Page ?? 1, query?.Limit ?? 50, recommendationId),
            static value => value.Select(x => x.ToHttpResponse()).ToList());

}
