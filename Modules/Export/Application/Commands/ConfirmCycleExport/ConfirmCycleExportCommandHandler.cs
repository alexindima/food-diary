using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Mediator;
using FoodDiary.Modules.Export.Application.Abstractions.Common;
using FoodDiary.Modules.Export.Application.Models;
using FoodDiary.Modules.Export.Application.Services;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Results;

namespace FoodDiary.Modules.Export.Application.Commands.ConfirmCycleExport;

public sealed class ConfirmCycleExportCommandHandler(
    ISender sender, ICurrentUserAccessService access, IUserConfirmationProfileReader profiles, ICycleExportCodeStore store)
    : ICommandHandler<ConfirmCycleExportCommand, Result<FileExportResult>> {
    public async Task<Result<FileExportResult>> Handle(ConfirmCycleExportCommand command, CancellationToken cancellationToken) {
        if (command.ChallengeId == Guid.Empty || command.ConfirmationCode is not { Length: 6 } || !command.ConfirmationCode.All(char.IsAsciiDigit)) {
            return Result.Failure<FileExportResult>(CycleExportConfirmation.InvalidCode);
        }

        Result<CycleExportConfirmation> resolved = await CycleExportConfirmation.ResolveAsync(
            sender, access, profiles, command.UserId, command.DateFrom, command.DateTo,
            command.TimeZoneOffsetMinutes, command.Channel, cancellationToken);
        if (resolved.IsFailure) {
            return Result.Failure<FileExportResult>(resolved.Error);
        }

        CycleExportConfirmation target = resolved.Value;
        bool accepted = await store.TryConsumeAsync(target.Source.Owner.Value, command.ChallengeId, target.Binding,
            command.ConfirmationCode, cancellationToken);
        return accepted
            ? Result.Success(target.Source.Generate(CycleExportScope.Sensitive))
            : Result.Failure<FileExportResult>(CycleExportConfirmation.InvalidCode);
    }
}
