using FoodDiary.Modules.Users.Contracts.Commands.InitializePendingBodyGoals;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Mappings;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.BodyMetrics.Application.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.BodyMetrics.Application.Abstractions.WeightEntries.Common;
using FoodDiary.Modules.BodyMetrics.Contracts.WeightEntries.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.BodyMetrics.Domain.ValueObjects.Ids;
using FoodDiary.Modules.BodyMetrics.Domain.ValueObjects;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;

namespace FoodDiary.Modules.BodyMetrics.Application.WeightEntries.Commands.UpdateWeightEntry;

public sealed class UpdateWeightEntryCommandHandler(
    IWeightEntryWriteRepository weightEntryRepository,
    ICurrentUserAccessService currentUserAccessService,
    ISender sender)
    : ICommandHandler<UpdateWeightEntryCommand, Result<WeightEntryModel>> {
    public async Task<Result<WeightEntryModel>> Handle(
        UpdateWeightEntryCommand command,
        CancellationToken cancellationToken) {
        Result<WeightEntryId> weightEntryIdResult = RequiredIdParser.Parse(
            command.WeightEntryId,
            nameof(command.WeightEntryId),
            "WeightKg entry id must not be empty.",
            value => new WeightEntryId(value));
        if (weightEntryIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<WeightEntryModel, WeightEntryId>(weightEntryIdResult);
        }

        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<WeightEntryModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        WeightEntryId weightEntryId = weightEntryIdResult.Value;
        WeightEntry? existingEntry = await weightEntryRepository.GetByIdAsync(
            weightEntryId,
            userId,
            asTracking: true,
            cancellationToken: cancellationToken);

        if (existingEntry is null) {
            return Result.Failure<WeightEntryModel>(WeightEntryErrors.NotAccessible(command.WeightEntryId));
        }

        if (!string.Equals(existingEntry.ToModel().Revision, command.ExpectedRevision, StringComparison.Ordinal)) {
            return Result.Failure<WeightEntryModel>(WeightEntryErrors.Changed);
        }

        var day = MeasurementDay.FromDateTimeEncoding(command.Date);
        DateTime normalizedDate = day.ToUtcDateTime();
        WeightEntry? duplicate = await weightEntryRepository.GetByDateAsync(
            userId,
            normalizedDate,
            cancellationToken);

        if (duplicate is not null && duplicate.Id != existingEntry.Id) {
            return Result.Failure<WeightEntryModel>(
                WeightEntryErrors.AlreadyExists(normalizedDate));
        }

        existingEntry.UpdateMeasurement(MeasuredWeightKg.Create(command.WeightKg), day);
        await weightEntryRepository.UpdateAsync(existingEntry, cancellationToken);

        await sender.Send(new InitializePendingBodyGoalsCommand(userId, existingEntry.Id.Value, day.Value, Weight: MeasuredWeightKg.Create(command.WeightKg)), cancellationToken);
        return Result.Success(existingEntry.ToModel());
    }
}
