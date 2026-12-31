using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Models;

namespace FoodDiary.Modules.Dietologist.Application.Queries.GetMyRecommendations;

public record GetMyRecommendationsQuery(
    Guid? UserId, int Page = 1, int Limit = 50, Guid? RecommendationId = null, bool? Archived = null, bool UnreadOnly = false)
    : IQuery<Result<IReadOnlyList<RecommendationModel>>>, IUserRequest;
