using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Contracts.Queries.GetCompletedFoodRecognition;
using FluentValidation.Results;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Meals.Application.Commands.CreateMeal;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Application.Common.Validators;
using FoodDiary.Modules.Meals.Application.Models;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Commands.CreateMealFromRecognition;

public sealed class CreateMealFromRecognitionCommandHandler(
    IMealRecognitionTransactionRunner transactions,
    IMealRecognitionReceiptRepository receipts,
    ISender recognitionResults,
    IRequestHandler<CreateMealCommand, Result<MealModel>> createMeal,
    ICurrentUserAccessService currentUserAccessService,
    TimeProvider timeProvider) : ICommandHandler<CreateMealFromRecognitionCommand, Result<RecognizedMealCreationModel>> {
    public async Task<Result<RecognizedMealCreationModel>> Handle(CreateMealFromRecognitionCommand command, CancellationToken cancellationToken) {
        Result<UserId> owner = await CurrentUserAccessResolver.ResolveAsync(command.UserId, currentUserAccessService, cancellationToken);
        if (owner.IsFailure) {
            return Result.Failure<RecognizedMealCreationModel>(owner.Error);
        }
        if (command.RecognitionId == Guid.Empty || command.OccurredAtUtc.Kind != DateTimeKind.Utc) {
            return Failure("Meal.InvalidRecognitionOperation", "Recognition ID and UTC meal time are required.", ErrorKind.Validation);
        }
        // PostgreSQL timestamps have microsecond precision; canonicalize before comparing replay payloads.
        var occurredAt = new DateTime(command.OccurredAtUtc.Ticks / 10 * 10, DateTimeKind.Utc);
        return await transactions.ExecuteSerializedAsync(owner.Value, async token => {
            Result<UserId> access = await CurrentUserAccessResolver.ResolveAsync(owner.Value, currentUserAccessService, token);
            if (access.IsFailure) {
                return Result.Failure<RecognizedMealCreationModel>(access.Error);
            }
            // Recognition ID is also the permanent operation ID; clients cannot remap a job to another operation.
            await transactions.LockOperationAsync(command.RecognitionId, token);
            MealRecognitionReceipt? existing = await receipts.FindByRecognitionAsync(owner.Value, command.RecognitionId, token);
            if (existing is not null) {
                return await ReplayAsync(existing, owner.Value, command.RecognitionId, occurredAt, token);
            }
            Result<CompletedFoodRecognitionModel> recognized = await recognitionResults.Send(
                new GetCompletedFoodRecognitionQuery(UserId: owner.Value.Value, JobId: command.RecognitionId), token);
            if (recognized.IsFailure) {
                return Result.Failure<RecognizedMealCreationModel>(recognized.Error);
            }
            CompletedFoodRecognitionModel recognition = recognized.Value;
            if (recognition.UserId != owner.Value.Value || recognition.Id != command.RecognitionId ||
                recognition.ImageAssetId == Guid.Empty || recognition.Items.Count == 0) {
                return Failure("Meal.InvalidRecognitionResult", "Recognition does not contain an owned complete result.", ErrorKind.Validation);
            }
            CreateMealCommand create = ToCreateCommand(owner.Value, occurredAt, recognition);
            ValidationResult validation = await new CreateMealCommandValidator().ValidateAsync(create, token);
            if (!validation.IsValid) {
                return Failure("Meal.InvalidRecognitionResult", "Recognition contains invalid meal values.", ErrorKind.Validation);
            }
            Result<MealModel> created = await createMeal.Handle(create, token);
            if (created.IsFailure) {
                return Result.Failure<RecognizedMealCreationModel>(created.Error);
            }
            var mealId = new MealId(created.Value.Id);
            uint version = await transactions.FlushCreatedMealAsync(mealId, owner.Value, token);
            var receipt = MealRecognitionReceipt.Create(command.RecognitionId, owner.Value, command.RecognitionId,
                mealId, version, occurredAt, timeProvider.GetUtcNow().UtcDateTime, TimeSpan.FromHours(24));
            await receipts.AddAsync(receipt, token);
            return Result.Success(ToModel(receipt));
        }, cancellationToken);
    }

    private async Task<Result<RecognizedMealCreationModel>> ReplayAsync(MealRecognitionReceipt receipt, UserId owner,
        Guid recognitionId, DateTime occurredAt, CancellationToken cancellationToken) {
        if (!receipt.Matches(owner, recognitionId, occurredAt)) {
            return Failure("Meal.RecognitionConflict", "The recognition was already saved with different input.", ErrorKind.Conflict);
        }
        if (!receipt.UndoneAtUtc.HasValue) {
            // Reuse the owned row lock inside the recognition transaction so a manual deletion
            // cannot be reported as a fresh save. Never recreate or undo a still-present meal.
            (Meal Meal, uint Version)? current = await receipts.LockMealForUndoAsync(owner, receipt.MealId, cancellationToken);
            if (current is null) {
                receipt.TryUndo(currentMealVersion: null, timeProvider.GetUtcNow().UtcDateTime);
            }
        }
        return Result.Success(ToModel(receipt));
    }

    private static CreateMealCommand ToCreateCommand(UserId owner, DateTime occurredAt, CompletedFoodRecognitionModel recognition) {
        MealAiItemInput[] items = [.. recognition.Items.Select(ToMealItem)];
        return new CreateMealCommand(owner.Value, occurredAt, MealType: null, Comment: recognition.Description,
            ImageUrl: null, recognition.ImageAssetId, Items: [],
            AiSessions: [new MealAiSessionInput(recognition.ImageAssetId, "Photo", recognition.UpdatedOnUtc, Notes: null, items)],
            IsNutritionAutoCalculated: true, ManualCalories: null, ManualProteins: null, ManualFats: null,
            ManualCarbs: null, ManualFiber: null, ManualAlcohol: null, PreMealSatietyLevel: 0, PostMealSatietyLevel: 0);
    }

    private static MealAiItemInput ToMealItem(CompletedFoodRecognitionItemModel item) {
        FoodNutritionItemModel nutrition = item.Nutrition;
        string? localName = item.LocalNameCandidates.FirstOrDefault(
            name => name is { Length: > 0 and <= MealAiItemInputValidator.NameMaxLength });
        return new MealAiItemInput(nutrition.Name, localName, (double)nutrition.Amount, nutrition.Unit,
            (double)nutrition.Calories, (double)nutrition.Protein, (double)nutrition.Fat,
            (double)nutrition.Carbs, (double)nutrition.Fiber, (double)nutrition.Alcohol);
    }

    private static RecognizedMealCreationModel ToModel(MealRecognitionReceipt receipt) =>
        new(receipt.OperationId, receipt.MealId.Value, receipt.UndoUntilUtc, receipt.UndoneAtUtc.HasValue);

    private static Result<RecognizedMealCreationModel> Failure(string code, string message, ErrorKind kind) =>
        Result.Failure<RecognizedMealCreationModel>(new Error(code, message, kind));
}
