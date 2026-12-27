using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Mappings;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.BodyMetrics.Application.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.BodyMetrics.Application.Abstractions.WaistEntries.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.BodyMetrics.Domain.ValueObjects.Ids;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;

namespace FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Commands.DeleteWaistEntry;

public sealed class DeleteWaistEntryCommandHandler(
    IWaistEntryWriteRepository waistEntryRepository,
    ICurrentUserAccessService currentUserAccessService)
    : ICommandHandler<DeleteWaistEntryCommand, Result> {
    public async Task<Result> Handle(DeleteWaistEntryCommand command, CancellationToken cancellationToken) {
        Result<WaistEntryId> waistEntryIdResult = RequiredIdParser.Parse(
            command.WaistEntryId,
            nameof(command.WaistEntryId),
            "WaistCm entry id must not be empty.",
            value => new WaistEntryId(value));
        if (waistEntryIdResult.IsFailure) {
            return RequiredIdParser.ToFailure(waistEntryIdResult);
        }

        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure(userIdResult);
        }

        UserId userId = userIdResult.Value;
        WaistEntryId waistEntryId = waistEntryIdResult.Value;
        WaistEntry? entry = await waistEntryRepository.GetByIdAsync(
            waistEntryId,
            userId,
            asTracking: true,
            cancellationToken);

        if (entry is null) {
            return Result.Failure(WaistEntryErrors.NotAccessible(command.WaistEntryId));
        }

        if (!string.Equals(entry.ToModel().Revision, command.ExpectedRevision, StringComparison.Ordinal)) {
            return Result.Failure(WaistEntryErrors.Changed);
        }

        await waistEntryRepository.DeleteAsync(entry, cancellationToken);
        return Result.Success();
    }
}
