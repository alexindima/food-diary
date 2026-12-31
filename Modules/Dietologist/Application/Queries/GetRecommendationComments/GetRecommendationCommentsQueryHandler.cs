using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.Common.Validation;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Application.Contracts.Common.Validation;

namespace FoodDiary.Modules.Dietologist.Application.Queries.GetRecommendationComments;

public sealed class GetRecommendationCommentsQueryHandler(
    IRecommendationCommentReadModelRepository commentRepository,
    IDietologistInvitationReadModelRepository invitationRepository,
    ICurrentUserAccessService currentUserAccessService,
    IReadSnapshotExecutor snapshots)
    : IQueryHandler<GetRecommendationCommentsQuery, Result<PagedResponse<RecommendationCommentModel>>> {
    public async Task<Result<PagedResponse<RecommendationCommentModel>>> Handle(
        GetRecommendationCommentsQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId, currentUserAccessService, cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<PagedResponse<RecommendationCommentModel>>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        Guid recommendationId = query.RecommendationId;
        Result<RecommendationId> recommendationIdResult = DietologistRequiredIdParser.Parse(
            recommendationId,
            nameof(recommendationId),
            "Recommendation id must not be empty.",
            value => new RecommendationId(value));
        if (recommendationIdResult.IsFailure) {
            return Result.Failure<PagedResponse<RecommendationCommentModel>>(recommendationIdResult.Error);
        }

        return await snapshots.ExecuteAsync(new ReadSnapshotBudget(TimeSpan.FromSeconds(5), 4),
            token => ReadAsync(recommendationIdResult.Value, userId, query, token), cancellationToken);
    }

    private async Task<Result<PagedResponse<RecommendationCommentModel>>> ReadAsync(
        RecommendationId recommendationId, UserId userId, GetRecommendationCommentsQuery query, CancellationToken cancellationToken) {
        RecommendationParticipantsReadModel? recommendation = await commentRepository.GetParticipantsAsync(
            recommendationId, cancellationToken);
        if (recommendation is null ||
            (recommendation.ClientUserId != userId && recommendation.DietologistUserId != userId)) {
            return Result.Failure<PagedResponse<RecommendationCommentModel>>(DietologistErrors.InvitationNotFound);
        }

        bool hideClientAuthorProfile = false;
        if (recommendation.ClientUserId != userId) {
            DietologistInvitationReadModel? active = await invitationRepository.GetActiveByClientAndDietologistReadModelAsync(
                recommendation.ClientUserId, userId, cancellationToken);
            if (active is null || recommendation.InvitationId?.Value != active.InvitationId) {
                return Result.Failure<PagedResponse<RecommendationCommentModel>>(DietologistErrors.InvitationNotFound);
            }
            hideClientAuthorProfile = !active.Permissions.ShareProfile;
        }

        int page = PaginationPolicy.NormalizePage(query.Page);
        int limit = PaginationPolicy.NormalizePageSize(query.Limit);
        (IReadOnlyList<RecommendationCommentReadModel> comments, int total) =
            await commentRepository.GetPageByRecommendationAsync(recommendationId, page, limit, query.NewestFirst, cancellationToken);
        int totalPages = total == 0 ? 0 : (int)Math.Ceiling(total / (double)limit);
        return Result.Success(new PagedResponse<RecommendationCommentModel>(
            comments.Select(comment => ToModel(
                comment, hideClientAuthorProfile && comment.AuthorUserId == recommendation.ClientUserId.Value)).ToArray(),
            page, limit, totalPages, total));

    }

    private static RecommendationCommentModel ToModel(RecommendationCommentReadModel comment, bool hideAuthorProfile) =>
        new(
            comment.Id,
            comment.RecommendationId,
            comment.AuthorUserId,
            hideAuthorProfile ? null : comment.AuthorFirstName,
            hideAuthorProfile ? null : comment.AuthorLastName,
            hideAuthorProfile ? null : comment.AuthorEmail,
            comment.Text,
            comment.CreatedAtUtc);
}
