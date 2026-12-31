using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.Commands.MarkRecommendationRead;

public record MarkRecommendationReadCommand(
    Guid? UserId,
    Guid RecommendationId,
    Guid? LastCommentId = null) : ICommand<Result>, IAtomicCommand, IUserRequest;
