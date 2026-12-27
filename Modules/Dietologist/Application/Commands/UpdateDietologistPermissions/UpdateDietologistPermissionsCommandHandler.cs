using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Dietologist.Application.Mappings;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Dietologist.Domain.Entities;

namespace FoodDiary.Modules.Dietologist.Application.Commands.UpdateDietologistPermissions;

public sealed class UpdateDietologistPermissionsCommandHandler(
    IDietologistInvitationCreationRepository invitationRepository,
    ICurrentUserAccessService currentUserAccessService)
    : ICommandHandler<UpdateDietologistPermissionsCommand, Result> {
    public async Task<Result> Handle(UpdateDietologistPermissionsCommand command, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver
            .ResolveAsync(command.UserId, currentUserAccessService, cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        IReadOnlyList<DietologistInvitation> open = await invitationRepository.GetOpenForUpdateAsync(userIdResult.Value, cancellationToken);
        if (open.Count == 0) {
            return Result.Failure(DietologistErrors.NoActiveRelationship);
        }

        DietologistInvitation invitation = open[0];
        if (invitation.Id.Value != command.ExpectedInvitationId || invitation.GetPermissions() != command.ExpectedPermissions.ToPermissions()) {
            return Result.Failure(DietologistErrors.RelationshipChanged);
        }

        invitation.UpdatePermissions(command.Permissions.ToPermissions());
        await invitationRepository.UpdateAsync(invitation, cancellationToken);
        return Result.Success();
    }
}
