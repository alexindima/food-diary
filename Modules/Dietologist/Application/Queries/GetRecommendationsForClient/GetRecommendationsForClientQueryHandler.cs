using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Dietologist.Application.Mappings;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Modules.Dietologist.Application.Models;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Queries.GetRecommendationsForClient;

public sealed class GetRecommendationsForClientQueryHandler(
    IDietologistInvitationReadModelRepository invitationRepository,
    IRecommendationReadModelRepository recommendationRepository,
    ICurrentUserAccessService currentUserAccessService)
    : IQueryHandler<GetRecommendationsForClientQuery, Result<IReadOnlyList<RecommendationModel>>> {
    public async Task<Result<IReadOnlyList<RecommendationModel>>> Handle(
        GetRecommendationsForClientQuery query, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<IReadOnlyList<RecommendationModel>>(userIdResult);
        }

        UserId dietologistUserId = userIdResult.Value;
        Guid clientUserId = query.ClientUserId;
        Result<UserId> clientResult = UserIdParser.Parse(
            clientUserId,
            Errors.Validation.Invalid(nameof(clientUserId), "Client user id must not be empty."));
        if (clientResult.IsFailure) {
            return UserIdParser.ToFailure<IReadOnlyList<RecommendationModel>>(clientResult);
        }

        UserId client = clientResult.Value;
        Result<DietologistPermissionsModel> accessResult = await DietologistAccessPolicy.EnsureCanAccessClientReadModelAsync(
            invitationRepository, dietologistUserId, client, cancellationToken);

        if (accessResult.IsFailure) {
            return Result.Failure<IReadOnlyList<RecommendationModel>>(accessResult.Error);
        }

        IReadOnlyList<RecommendationReadModel> recommendations = await recommendationRepository.GetByDietologistAndClientReadModelsAsync(
            dietologistUserId, client, limit: PaginationPolicy.NormalizePageSize(query.Limit, 50),
            page: PaginationPolicy.NormalizePage(query.Page),
            recommendationId: query.RecommendationId is Guid id ? new RecommendationId(id) : null,
            cancellationToken: cancellationToken);
        var models = recommendations.Select(recommendation => recommendation.ToModel()).ToList();
        return Result.Success<IReadOnlyList<RecommendationModel>>(models);

    }

}
