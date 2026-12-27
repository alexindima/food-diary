using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Hydration.Domain.ValueObjects;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Gamification.Contracts.Achievements.Common;
using FoodDiary.Modules.Hydration.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Hydration.Application.Models;
using FoodDiary.Modules.Hydration.Application.Validators;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Hydration.Application.Commands.CreateHydrationFromOperation;

public sealed class CreateHydrationFromOperationCommandHandler(
    IHydrationEntryWriteRepository entries,
    IHydrationOperationReceiptRepository receipts,
    ICurrentUserAccessService currentUserAccessService,
    IHydrationOperationTransactionRunner transactionRunner,
    IAchievementEvaluationOutbox evaluations) : ICommandHandler<CreateHydrationFromOperationCommand, Result<HydrationOperationModel>> {
    public async Task<Result<HydrationOperationModel>> Handle(CreateHydrationFromOperationCommand command, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, currentUserAccessService, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<HydrationOperationModel>(owner.Error);
        }
        Result amount = HydrationValidators.ValidateAmount(command.AmountMl);
        if (amount.IsFailure) {
            return Result.Failure<HydrationOperationModel>(amount.Error);
        }
        if (command.OperationId == Guid.Empty || command.TimestampUtc.Kind != DateTimeKind.Utc) {
            return Result.Failure<HydrationOperationModel>(new Error("Hydration.InvalidOperation", "Operation ID and UTC timestamp are required.", ErrorKind.Validation));
        }
        return await transactionRunner.ExecuteSerializedAsync(owner.Value, command.OperationId,
            token => CreateAsync(command, owner.Value, token), cancellationToken);
    }

    private async Task<Result<HydrationOperationModel>> CreateAsync(CreateHydrationFromOperationCommand command, UserId userId, CancellationToken cancellationToken) {
        HydrationOperationReceipt? existing = await receipts.FindAsync(userId, command.OperationId, cancellationToken);
        if (existing is not null) {
            return existing.OperationId == command.OperationId && existing.Matches(userId, command.AmountMl, command.TimestampUtc)
                ? Result.Success(ToModel(existing))
                : Result.Failure<HydrationOperationModel>(new Error("Hydration.OperationConflict", "The operation was already saved with different input.", ErrorKind.Conflict));
        }
        var timestamp = new DateTime(command.TimestampUtc.Ticks / 10 * 10, DateTimeKind.Utc);
        var entry = HydrationEntry.CreateWithAmount(userId, timestamp, HydrationAmount.FromMilliliters(command.AmountMl));
        var receipt = HydrationOperationReceipt.Create(command.OperationId, entry);
        // The serialized transaction saves the entry and permanent receipt together.
        await entries.AddAsync(entry, cancellationToken);
        await receipts.AddAsync(receipt, cancellationToken);
        await evaluations.EnqueueAsync(userId, cancellationToken);
        return Result.Success(ToModel(receipt));
    }

    private static HydrationOperationModel ToModel(HydrationOperationReceipt receipt) =>
        new(receipt.OperationId, receipt.EntryId.Value, receipt.TimestampUtc, receipt.AmountMl);
}
