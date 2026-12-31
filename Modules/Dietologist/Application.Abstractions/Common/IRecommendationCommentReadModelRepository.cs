using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Common;

public interface IRecommendationCommentReadModelRepository {
    Task<RecommendationCommentId?> GetVisibleReplyAsync(
        RecommendationId recommendationId,
        UserId dietologistId,
        RecommendationCommentId lastCommentId,
        CancellationToken cancellationToken);

    Task<RecommendationParticipantsReadModel?> GetParticipantsAsync(
        RecommendationId recommendationId,
        CancellationToken cancellationToken = default);

    Task<bool> IsParticipantAsync(
        RecommendationId recommendationId,
        UserId userId,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<RecommendationCommentReadModel>> GetByRecommendationAsync(
        RecommendationId recommendationId,
        CancellationToken cancellationToken = default);

    async Task<(IReadOnlyList<RecommendationCommentReadModel> Items, int Total)> GetPageByRecommendationAsync(
        RecommendationId recommendationId, int page, int limit, bool newestFirst = false, CancellationToken cancellationToken = default) {
        IReadOnlyList<RecommendationCommentReadModel> all = await GetByRecommendationAsync(recommendationId, cancellationToken);
        return ((newestFirst ? all.Reverse() : all).Skip((page - 1) * limit).Take(limit).ToArray(), all.Count);
    }
}
