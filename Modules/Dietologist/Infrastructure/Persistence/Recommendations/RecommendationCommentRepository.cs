using Microsoft.EntityFrameworkCore;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;

namespace FoodDiary.Modules.Dietologist.Infrastructure.Persistence.Recommendations;

internal sealed class RecommendationCommentRepository(DbSet<RecommendationComment> records) : IRecommendationCommentWriteRepository {
    public async Task<RecommendationComment> AddAsync(
        RecommendationComment comment,
        CancellationToken cancellationToken = default) {
        await records.AddAsync(comment, cancellationToken);
        return comment;
    }
}
