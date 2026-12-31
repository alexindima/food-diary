using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;

namespace FoodDiary.Modules.Dietologist.Application.Commands.MarkRecommendationRead;

public sealed class MarkRecommendationReadCommandHandler(
    IRecommendationWriteRepository recommendationRepository,
    ICurrentUserAccessService currentUserAccessService,
    IRecommendationCommentReadModelRepository comments)
    : ICommandHandler<MarkRecommendationReadCommand, Result> {
    public async Task<Result> Handle(MarkRecommendationReadCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver
            .ResolveAsync(command.UserId, currentUserAccessService, cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        UserId userId = userIdResult.Value;
        Result<RecommendationId> recommendationIdResult = DietologistRequiredIdParser.Parse(
            command.RecommendationId,
            nameof(command.RecommendationId),
            "Recommendation id must not be empty.",
            value => new RecommendationId(value));
        if (recommendationIdResult.IsFailure) {
            return DietologistRequiredIdParser.ToFailure(recommendationIdResult);
        }

        RecommendationId recommendationId = recommendationIdResult.Value;

        Recommendation? recommendation = await recommendationRepository.GetByIdAsync(
            recommendationId, asTracking: true, cancellationToken: cancellationToken);

        if (recommendation is null || recommendation.ClientUserId != userId) {
            return Result.Failure(DietologistErrors.InvitationNotFound);
        }

        RecommendationCommentId? reply = command.LastCommentId is Guid visibleId
            ? await comments.GetVisibleReplyAsync(recommendation.Id, recommendation.DietologistUserId,
                new RecommendationCommentId(visibleId), cancellationToken)
            : null;
        if (recommendation.IsRead && (reply is null || reply == recommendation.LastReadReplyId)) {
            return Result.Success();
        }
        recommendation.MarkAsRead(reply);
        await recommendationRepository.UpdateAsync(recommendation, cancellationToken);
        return Result.Success();
    }
}
