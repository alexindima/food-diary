using FoodDiary.Modules.Users.Contracts.Commands.InitializePendingBodyGoals;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Mappings;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.BodyMetrics.Application.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.BodyMetrics.Application.Abstractions.WaistEntries.Common;
using FoodDiary.Modules.BodyMetrics.Contracts.WaistEntries.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.BodyMetrics.Domain.ValueObjects.Ids;
using FoodDiary.Modules.BodyMetrics.Domain.ValueObjects;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;

namespace FoodDiary.Modules.BodyMetrics.Application.WaistEntries.Commands.UpdateWaistEntry;

public sealed class UpdateWaistEntryCommandHandler(
    IWaistEntryWriteRepository waistEntryRepository,
    ICurrentUserAccessService currentUserAccessService,
    ISender sender)
    : ICommandHandler<UpdateWaistEntryCommand, Result<WaistEntryModel>> {
    public async Task<Result<WaistEntryModel>> Handle(
        UpdateWaistEntryCommand command,
        CancellationToken cancellationToken) {
        Result<WaistEntryId> waistEntryIdResult = RequiredIdParser.Parse(
            command.WaistEntryId,
            nameof(command.WaistEntryId),
            "WaistCm entry id must not be empty.",
            value => new WaistEntryId(value));
        if (waistEntryIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<WaistEntryModel, WaistEntryId>(waistEntryIdResult);
        }

        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<WaistEntryModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        WaistEntryId waistEntryId = waistEntryIdResult.Value;
        WaistEntry? entry = await waistEntryRepository.GetByIdAsync(
            waistEntryId,
            userId,
            asTracking: true,
            cancellationToken);

        if (entry is null) {
            return Result.Failure<WaistEntryModel>(WaistEntryErrors.NotAccessible(command.WaistEntryId));
        }

        if (!string.Equals(entry.ToModel().Revision, command.ExpectedRevision, StringComparison.Ordinal)) {
            return Result.Failure<WaistEntryModel>(WaistEntryErrors.Changed);
        }

        var day = MeasurementDay.FromDateTimeEncoding(command.Date);
        DateTime normalizedDate = day.ToUtcDateTime();
        WaistEntry? existing = await waistEntryRepository.GetByDateAsync(
            userId,
            normalizedDate,
            cancellationToken);

        if (existing is not null && existing.Id != entry.Id) {
            return Result.Failure<WaistEntryModel>(
                WaistEntryErrors.AlreadyExists(normalizedDate));
        }

        entry.UpdateMeasurement(MeasuredWaistCm.Create(command.CircumferenceCm), day);
        await waistEntryRepository.UpdateAsync(entry, cancellationToken);
        await sender.Send(new InitializePendingBodyGoalsCommand(userId, entry.Id.Value, day.Value, Waist: MeasuredWaistCm.Create(command.CircumferenceCm)), cancellationToken);
        return Result.Success(entry.ToModel());
    }
}
