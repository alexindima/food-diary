using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Entities;

namespace FoodDiary.Modules.Dietologist.Application.Commands.RevokeInvitation;

public sealed class RevokeInvitationCommandHandler(
    IDietologistInvitationCreationRepository invitationRepository,
    ICurrentUserAccessService currentUserAccessService)
    : ICommandHandler<RevokeInvitationCommand, Result> {
    public async Task<Result> Handle(RevokeInvitationCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver
            .ResolveAsync(command.UserId, currentUserAccessService, cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        IReadOnlyList<DietologistInvitation> open = await invitationRepository.GetOpenForUpdateAsync(userIdResult.Value, cancellationToken);
        if (open.Count == 0) {
            return Result.Failure(DietologistErrors.NoActiveRelationship);
        }

        // Only the displayed relationship authorizes closing the legacy offers alongside it.
        if (open[0].Id.Value != command.ExpectedInvitationId) {
            return Result.Failure(DietologistErrors.RelationshipChanged);
        }

        foreach (DietologistInvitation invitation in open) {
            invitation.Revoke();
            await invitationRepository.UpdateAsync(invitation, cancellationToken);
        }
        return Result.Success();
    }
}
