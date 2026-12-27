using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Hydration.Application.Mappings;
using FoodDiary.Modules.Hydration.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Hydration.Domain.ValueObjects;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Hydration.Application.Internal;
using FoodDiary.Modules.Gamification.Contracts.Achievements.Common;
using FoodDiary.Modules.Hydration.Application.Abstractions.Common;

using FoodDiary.Modules.Hydration.Contracts.Models;
using FoodDiary.Modules.Hydration.Application.Validators;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Hydration.Application.Commands.UpdateHydrationEntry;

public sealed class UpdateHydrationEntryCommandHandler(
    IHydrationEntryWriteRepository repository,
    ICurrentUserAccessService currentUserAccessService,
    IAchievementEvaluationOutbox evaluations) : ICommandHandler<UpdateHydrationEntryCommand, Result<HydrationEntryModel>> {
    public async Task<Result<HydrationEntryModel>> Handle(
        UpdateHydrationEntryCommand command,
        CancellationToken cancellationToken) {
        Result<HydrationEntryId> hydrationEntryIdResult = RequiredIdParser.Parse(
            command.HydrationEntryId,
            nameof(command.HydrationEntryId),
            "Hydration entry id must not be empty.",
            value => new HydrationEntryId(value));
        if (hydrationEntryIdResult.IsFailure) {
            return RequiredIdParser.ToFailure<HydrationEntryModel, HydrationEntryId>(hydrationEntryIdResult);
        }

        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            command.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<HydrationEntryModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        HydrationEntryId hydrationEntryId = hydrationEntryIdResult.Value;

        HydrationEntry? entry = await repository.GetByIdForUpdateAsync(
            hydrationEntryId,
            cancellationToken);
        if (entry is null || entry.UserId != userId) {
            return Result.Failure<HydrationEntryModel>(HydrationEntryErrors.NotAccessible(command.HydrationEntryId));
        }

        if (command.Observed is { } observed && (observed.TimestampUtc != entry.Timestamp || observed.AmountMl != entry.AmountMl)) {
            return Result.Failure<HydrationEntryModel>(new Error("Hydration.EntryChanged", "Reload the water entry before correcting it.", ErrorKind.Conflict));
        }

        if (command.AmountMl.HasValue) {
            Result validation = HydrationValidators.ValidateAmount(command.AmountMl.Value);
            if (validation.IsFailure) {
                return Result.Failure<HydrationEntryModel>(validation.Error);
            }
        }

        DateTime? timestampUtc = command.TimestampUtc.HasValue
            ? UtcDateNormalizer.NormalizeInstantPreservingUnspecifiedAsUtc(command.TimestampUtc.Value)
            : null;
        HydrationAmount? amount = command.AmountMl.HasValue ? HydrationAmount.FromMilliliters(command.AmountMl.Value) : null;
        DateTime previousTimestamp = entry.Timestamp;
        entry.UpdateDetails(amount, timestampUtc);
        await repository.UpdateAsync(entry, cancellationToken);
        if (entry.Timestamp != previousTimestamp) {
            await evaluations.EnqueueAsync(userId, cancellationToken);
        }

        return Result.Success(entry.ToModel());
    }
}
