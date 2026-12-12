using FoodDiary.Modules.Dietologist.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Enums;
using FoodDiary.Modules.Dietologist.Application.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Notifications.Contracts.Common;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.Dietologist.Domain.Entities;

namespace FoodDiary.Modules.Dietologist.Application.Commands.DeclineInvitation;

public sealed class DeclineInvitationCommandHandler(
    IDietologistInvitationCreationRepository invitationRepository,
    IPasswordHasher passwordHasher,
    INotificationWriter notificationWriter,
    INotificationClientRefreshService notificationClientRefreshService,
    IPostCommitActionQueue postCommitActionQueue)
    : ICommandHandler<DeclineInvitationCommand, Result> {
    public async Task<Result> Handle(DeclineInvitationCommand command, CancellationToken cancellationToken) {
        Result<DietologistInvitationId> invitationIdResult = DietologistRequiredIdParser.Parse(
            command.InvitationId,
            nameof(command.InvitationId),
            "Invitation id must not be empty.",
            value => new DietologistInvitationId(value));
        if (invitationIdResult.IsFailure) {
            return DietologistRequiredIdParser.ToFailure(invitationIdResult);
        }

        DietologistInvitationId invitationId = invitationIdResult.Value;
        DietologistInvitation? invitation = await invitationRepository.GetForResponseAsync(invitationId, cancellationToken);

        if (invitation is null || invitation.Status != DietologistInvitationStatus.Pending) {
            return Result.Failure(DietologistErrors.InvitationNotFound);
        }

        if (!passwordHasher.Verify(command.Token, invitation.TokenHash)) {
            return Result.Failure(DietologistErrors.InvitationInvalidToken);
        }

        if (invitation.IsExpired()) {
            return Result.Failure(DietologistErrors.InvitationExpired);
        }

        invitation.Decline();
        await invitationRepository.UpdateAsync(invitation, cancellationToken);
        await DietologistInvitationClientNotifier.NotifyDeclinedAsync(
            notificationWriter,
            notificationClientRefreshService,
            postCommitActionQueue,
            invitation.ClientUserId,
            invitation.DietologistEmail,
            invitation.Id.Value.ToString(),
            cancellationToken);
        return Result.Success();
    }
}
