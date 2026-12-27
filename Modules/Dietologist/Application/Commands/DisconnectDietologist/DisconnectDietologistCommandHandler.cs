using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Entities;
using FoodDiary.Modules.Dietologist.Domain.Enums;

namespace FoodDiary.Modules.Dietologist.Application.Commands.DisconnectDietologist;

public sealed class DisconnectDietologistCommandHandler(
    IDietologistInvitationCreationRepository invitationRepository,
    ICurrentUserAccessService currentUserAccessService)
    : ICommandHandler<DisconnectDietologistCommand, Result> {
    public async Task<Result> Handle(DisconnectDietologistCommand command, CancellationToken cancellationToken) {
        Result<UserId> dietologistUserIdResult = await CurrentUserAccessResolver
            .ResolveAsync(command.UserId, currentUserAccessService, cancellationToken);
        if (dietologistUserIdResult.IsFailure) {
            return Result.Failure(dietologistUserIdResult.Error);
        }

        UserId dietologistUserId = dietologistUserIdResult.Value;
        Result<UserId> clientUserIdResult = UserIdParser.Parse(
            command.ClientUserId,
            Errors.Validation.Invalid(nameof(command.ClientUserId), "Client user ID is required"));
        if (clientUserIdResult.IsFailure) {
            return UserIdParser.ToFailure(clientUserIdResult);
        }

        UserId clientUserId = clientUserIdResult.Value;
        IReadOnlyList<DietologistInvitation> open = await invitationRepository.GetOpenForUpdateAsync(clientUserId, cancellationToken);
        DietologistInvitation? invitation = open.FirstOrDefault(i =>
            i.Status == DietologistInvitationStatus.Accepted && i.DietologistUserId == dietologistUserId);

        if (invitation is null) {
            return Result.Failure(DietologistErrors.NoActiveRelationship);
        }

        if (invitation.Id.Value != command.ExpectedInvitationId) {
            return Result.Failure(DietologistErrors.RelationshipChanged);
        }

        invitation.Revoke();
        await invitationRepository.UpdateAsync(invitation, cancellationToken);
        return Result.Success();
    }
}
