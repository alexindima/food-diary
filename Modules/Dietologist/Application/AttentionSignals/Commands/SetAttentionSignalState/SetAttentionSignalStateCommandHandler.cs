using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Audit.Contracts.Audit.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Common;
using FoodDiary.Modules.Dietologist.Application.Abstractions.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Models;
using FoodDiary.Modules.Dietologist.Application.AttentionSignals.Policies;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Dietologist.Application.AttentionSignals.Commands.SetAttentionSignalState;

public sealed class SetAttentionSignalStateCommandHandler(
    IDietologistInvitationCreationRepository locks,
    IDietologistInvitationReadModelRepository invitationRepository,
    IAuditEntryWriter auditWriter,
    ICurrentUserAccessService userContextService,
    TimeProvider timeProvider)
    : ICommandHandler<SetAttentionSignalStateCommand, Result> {
    public async Task<Result> Handle(
        SetAttentionSignalStateCommand command,
        CancellationToken cancellationToken) {
        Result<UserId> dietologistIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            userContextService,
            cancellationToken);
        if (dietologistIdResult.IsFailure) {
            return Result.Failure(dietologistIdResult.Error);
        }

        Result<UserId> clientIdResult = UserIdParser.Parse(
            command.ClientUserId,
            Errors.Validation.Invalid(nameof(command.ClientUserId), "Client user id must not be empty."));
        if (clientIdResult.IsFailure) {
            return Result.Failure(clientIdResult.Error);
        }

        UserId clientId = clientIdResult.Value;
        await locks.LockClientAsync(clientId, cancellationToken);
        DietologistInvitationReadModel? invitation = await invitationRepository.GetActiveByClientAndDietologistReadModelAsync(
            clientId, dietologistIdResult.Value, cancellationToken);
        if (invitation is null) {
            return Result.Failure(DietologistErrors.AccessDenied);
        }

        DateTime nowUtc = timeProvider.GetUtcNow().UtcDateTime;
        Result<AttentionSignalState> state = AttentionSignalStatePolicy.Decide(command, nowUtc);
        if (state.IsFailure) {
            return Result.Failure(state.Error);
        }
        if (!AttentionSignalPolicy.CanManage(command.SignalId, invitation, nowUtc)) {
            return Result.Failure(DietologistErrors.PermissionDenied);
        }

        await AttentionSignalAudit.RecordAsync(
            auditWriter, dietologistIdResult.Value, clientId, command.SignalId, state.Value, cancellationToken);
        return Result.Success();
    }
}
