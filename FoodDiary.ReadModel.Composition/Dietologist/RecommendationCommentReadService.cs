using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Dietologist;

internal sealed class RecommendationCommentReadService(ICompositionReadContext context) : IRecommendationCommentReadModelRepository {
    public Task<RecommendationCommentId?> GetVisibleReplyAsync(
        RecommendationId recommendationId, UserId replyAuthorId, RecommendationCommentId lastCommentId,
        CancellationToken cancellationToken) {
        // Match the visible page head and resolve the other participant’s reply in the same snapshot.
        IQueryable<RecommendationComment> comments = context.RecommendationComments.AsNoTracking()
            .Where(c => c.RecommendationId == recommendationId);
        return comments.OrderByDescending(c => c.CreatedOnUtc).ThenByDescending(c => c.Id)
            .Take(1).Where(c => c.Id == lastCommentId)
            .Select(c => comments.Where(reply => reply.AuthorUserId == replyAuthorId)
                .OrderByDescending(reply => reply.CreatedOnUtc).ThenByDescending(reply => reply.Id)
                .Select(reply => (RecommendationCommentId?)reply.Id).FirstOrDefault())
            .SingleOrDefaultAsync(cancellationToken);
    }

    public Task<RecommendationParticipantsReadModel?> GetParticipantsAsync(
        RecommendationId recommendationId,
        CancellationToken cancellationToken = default) =>
        context.Recommendations.AsNoTracking()
            .Where(recommendation => recommendation.Id == recommendationId)
            .Select(recommendation => new RecommendationParticipantsReadModel(
                recommendation.ClientUserId, recommendation.DietologistUserId, recommendation.InvitationId))
            .SingleOrDefaultAsync(cancellationToken);

    public async Task<(IReadOnlyList<RecommendationCommentReadModel> Items, int Total)> GetPageByRecommendationAsync(
        RecommendationId recommendationId, int page, int limit, bool newestFirst = false, CancellationToken cancellationToken = default) {
        int normalizedPage = Math.Clamp(page, 1, 10_000);
        int normalizedLimit = Math.Clamp(limit, 1, 100);
        IQueryable<RecommendationComment> query = context.RecommendationComments.AsNoTracking()
            .Where(comment => comment.RecommendationId == recommendationId);
        int total = await query.CountAsync(cancellationToken);
        IOrderedQueryable<RecommendationComment> ordered = newestFirst
            ? query.OrderByDescending(c => c.CreatedOnUtc).ThenByDescending(c => c.Id)
            : query.OrderBy(c => c.CreatedOnUtc).ThenBy(c => c.Id);
        List<RecommendationCommentReadModel> items = await ordered.AsNoTracking()
            .Skip((normalizedPage - 1) * normalizedLimit)
            .Take(normalizedLimit)
            .Join(context.Users.AsNoTracking(), comment => comment.AuthorUserId, user => user.Id, (comment, user) => new RecommendationCommentReadModel(
                comment.Id.Value, comment.RecommendationId.Value, comment.AuthorUserId.Value,
                user.FirstName, user.LastName, user.Email, comment.Text, comment.CreatedOnUtc))
            .ToListAsync(cancellationToken);
        return (items, total);
    }

    public Task<bool> IsParticipantAsync(RecommendationId recommendationId, UserId userId, CancellationToken cancellationToken = default) =>
        context.Recommendations.AsNoTracking().AnyAsync(
            recommendation => recommendation.Id == recommendationId &&
                (recommendation.ClientUserId == userId || recommendation.DietologistUserId == userId),
            cancellationToken);

    public async Task<IReadOnlyList<RecommendationCommentReadModel>> GetByRecommendationAsync(
        RecommendationId recommendationId,
        CancellationToken cancellationToken = default) {
        return await context.RecommendationComments
            .AsNoTracking()
            .Where(comment => comment.RecommendationId == recommendationId)
            .OrderBy(comment => comment.CreatedOnUtc)
            .ThenBy(comment => comment.Id)
            .Join(context.Users.AsNoTracking(), comment => comment.AuthorUserId, user => user.Id, (comment, user) => new RecommendationCommentReadModel(
                comment.Id.Value,
                comment.RecommendationId.Value,
                comment.AuthorUserId.Value,
                user.FirstName,
                user.LastName,
                user.Email,
                comment.Text,
                comment.CreatedOnUtc))
            .ToListAsync(cancellationToken);
    }
}
