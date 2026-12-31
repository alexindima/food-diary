using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Mappings;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Queries.GetMyRecommendations;

public sealed class GetMyRecommendationsQueryHandler(
    IRecommendationReadModelRepository recommendationRepository,
    ICurrentUserAccessService currentUserAccessService)
    : IQueryHandler<GetMyRecommendationsQuery, Result<IReadOnlyList<RecommendationModel>>> {
    public async Task<Result<IReadOnlyList<RecommendationModel>>> Handle(
        GetMyRecommendationsQuery query, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<IReadOnlyList<RecommendationModel>>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        IReadOnlyList<RecommendationReadModel> recommendations = await recommendationRepository.GetByClientReadModelsAsync(userId, limit: PaginationPolicy.NormalizePageSize(query.Limit, 50),
            page: PaginationPolicy.NormalizePage(query.Page),
            recommendationId: query.RecommendationId is Guid id ? new RecommendationId(id) : null,
            archived: query.Archived,
            unreadOnly: query.UnreadOnly,
            cancellationToken: cancellationToken);
        var models = recommendations.Select(recommendation => recommendation.ToModel()).ToList();
        return Result.Success<IReadOnlyList<RecommendationModel>>(models);

    }

}
