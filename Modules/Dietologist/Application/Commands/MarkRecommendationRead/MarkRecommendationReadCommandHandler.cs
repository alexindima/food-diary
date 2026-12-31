using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Application.Common;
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
    IRecommendationCommentReadModelRepository comments,
    IDietologistInvitationCreationRepository invitationLocks,
    IDietologistInvitationReadModelRepository invitations)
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

        Recommendation? thread = await recommendationRepository.GetByIdAsync(recommendationId, cancellationToken: cancellationToken);
        if (thread is null || (thread.ClientUserId != userId && thread.DietologistUserId != userId)) {
            return Result.Failure(DietologistErrors.InvitationNotFound);
        }

        bool clientView = thread.ClientUserId == userId;
        if (clientView) {
            // Clients retain access to their own history after a disconnection.
            await invitationLocks.LockClientAsync(userId, cancellationToken);
        } else {
            Result<DietologistInvitationId> access = await DietologistAccessPolicy.LockRecommendationRelationshipAsync(
                invitationLocks, invitations, userId, thread.ClientUserId, thread, cancellationToken);
            if (access.IsFailure) {
                return Result.Failure(DietologistErrors.InvitationNotFound);
            }
        }

        // Both readers and comment creation serialize on the same client. Track only after waiting
        // so a concurrent acknowledgement is retained and IsRead changes only on the first client read.
        Recommendation? recommendation = await recommendationRepository.GetByIdAsync(
            recommendationId, asTracking: true, cancellationToken: cancellationToken);
        if (recommendation is null || recommendation.InvitationId != thread.InvitationId) {
            return Result.Failure(DietologistErrors.InvitationNotFound);
        }

        RecommendationCommentId? reply = command.LastCommentId is Guid visibleId
            ? await comments.GetVisibleReplyAsync(recommendation.Id,
                clientView ? recommendation.DietologistUserId : recommendation.ClientUserId,
                new RecommendationCommentId(visibleId), cancellationToken)
            : null;
        if (clientView) {
            recommendation.MarkAsRead(reply);
        } else if (reply.HasValue) {
            recommendation.MarkClientReplyAsRead(reply.Value);
        }

        return Result.Success();
    }
}
