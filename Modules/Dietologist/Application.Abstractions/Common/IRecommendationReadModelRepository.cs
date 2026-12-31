using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Common;

public interface IRecommendationReadModelRepository {
    Task<RecommendationReadModel?> GetLatestClientReplyAsync(
        UserId dietologistUserId, UserId clientUserId, DietologistInvitationId invitationId,
        CancellationToken cancellationToken);

    Task<IReadOnlyList<RecommendationReadModel>> GetByClientReadModelsAsync(
        UserId clientUserId,
        int limit = 50,
        int page = 1,
        RecommendationId? recommendationId = null,
        bool? archived = null,
        bool unreadOnly = false,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<RecommendationReadModel>> GetByDietologistAndClientReadModelsAsync(
        UserId dietologistUserId,
        UserId clientUserId,
        int limit = 50,
        int page = 1,
        RecommendationId? recommendationId = null,
        CancellationToken cancellationToken = default);

    Task<DateOnly?> GetMealDateAsync(UserId clientId, Guid mealId, CancellationToken cancellationToken);
}
